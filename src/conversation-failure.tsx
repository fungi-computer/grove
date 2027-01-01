import { failureMessage } from "@fungi.computer/agar/errors";
import { ConversationCodeUnavailable } from "@fungi.computer/parakeet/conversation-view";
import { Button } from "@fungi.computer/caps/components/button";
import { lostModuleReason } from "./lost-module.js";
import { ShiitakeError } from "@fungi.computer/session-wire";

/** The conversation owner's import failure, with the same cause as lazy UI. */
export function conversationFailureMessage(
  error: string | ConversationCodeUnavailable,
): string {
  return error instanceof ConversationCodeUnavailable
    ? `Chat couldn't load: ${lostModuleReason(error, globalThis.navigator.onLine)}. Reload to try again.`
    : error;
}

/** Preserve code failures; ordinary creation failures keep their cause wording. */
export function conversationStartFailure(
  cause: unknown,
): string | ConversationCodeUnavailable {
  if (
    cause instanceof ShiitakeError &&
    cause.boundary === "contract" &&
    cause.cause === "rejected"
  )
    return cause.message;
  return cause instanceof ConversationCodeUnavailable
    ? cause
    : failureMessage("The conversation could not be started", cause);
}

/** Recovery for an asynchronous code download outside a React lazy boundary. */
export function ReloadChat() {
  return (
    <Button
      variant="outline"
      onClick={() => {
        globalThis.location.reload();
      }}
    >
      Reload
    </Button>
  );
}
