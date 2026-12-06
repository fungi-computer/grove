import * as Schema from "effect/Schema";
import type { AppSetup } from "@fungi.computer/agar";
import { AppStorageError, type AppStorage } from "@fungi.computer/agar/storage";

/** The Team storage key Grove declares for the one setup prompt it sends. */
export const setupPromptStorageKey = "setup-prompt";

/**
 * What a new Team's first conversation says for the person. Short on purpose:
 * it is the first bubble and the Inbox title. The starter Agent's setup-fungi
 * skill holds the interview, plan and approval script.
 */
export const setupPromptText = "Set me up";

const decodeClaim = Schema.decodeUnknownSync(
  Schema.Struct({
    requestId: Schema.NonEmptyString,
    sessionId: Schema.NonEmptyString,
  }),
);

/**
 * Whether the Team's setup is waiting for its first prompt: the host says setup
 * is pending, and a model is not known to be missing. A host that cannot say
 * whether a model is connected (the Hub reports `unknown`) still sends; the
 * Agent's own reply names a missing model.
 */
export function setupAwaitsPrompt(setup: AppSetup | undefined): boolean {
  return setup?.completion === "pending" && setup.models !== "missing";
}

/**
 * The request ID to send the Team's setup prompt with into `sessionId`, or null
 * when it is not this frame's to send. The first owner to ask wins a Team-scope
 * claim that stores the request ID and the conversation it is for. An owner who
 * finds the claim already held for this same conversation (a reload before the
 * prompt was admitted, or a second tab) gets the same request ID back: the
 * Agent admits one request ID once, so sending it again is safe and the
 * prompt cannot be lost between the claim and the send. A claim for another
 * conversation (every conversation was deleted and a new one began) sends
 * nothing, and a member who may not run setup is refused the claim and sends
 * nothing.
 */
export async function claimSetupPrompt(
  storage: Pick<AppStorage, "claim">,
  sessionId: string,
  generate: () => string,
): Promise<string | null> {
  try {
    const settled = await storage.claim({
      key: setupPromptStorageKey,
      scope: "team",
      value: { requestId: generate(), sessionId },
    });
    const held = decodeClaim(settled.value);
    return settled.claimed || held.sessionId === sessionId
      ? held.requestId
      : null;
  } catch (cause) {
    if (cause instanceof AppStorageError && cause.code === "owner_required")
      return null;
    throw cause;
  }
}

/**
 * After a reload: the request ID to send the setup prompt with again, only when
 * the Team's claim, read as it stands, was made for the conversation on screen
 * and this member may run setup. Nothing is ever claimed here: a Team with no
 * claim (one already mid-setup before this existed, or a conversation the
 * person started themselves) sends nothing, and a claim for another
 * conversation sends nothing.
 */
export async function setupPromptToResend(
  storage: Pick<AppStorage, "read">,
  sessionId: string,
): Promise<string | null> {
  const resolved = await storage.read(setupPromptStorageKey);
  if (!resolved.canWriteTeam || resolved.team === null) return null;
  const held = decodeClaim(resolved.team.value);
  return held.sessionId === sessionId ? held.requestId : null;
}
