import { failureMessage } from "@fungi.computer/agar/errors";
import { ConversationCodeUnavailable } from "@fungi.computer/parakeet/conversation-view";
import { Alert } from "@fungi.computer/caps/components/alert";
import { Button } from "@fungi.computer/caps/components/button";
import { Component, lazy, type ComponentType, type ReactNode } from "react";

/**
 * Grove's window and its conversations load their code on first use. A module
 * lost to a dropped connection, a network change or a deploy that retired it
 * leaves nothing to draw, so the load failure carries its cause up to the
 * boundary that says why and offers Reload. (Hub keeps the same idea for its
 * pages in `customer/lost-module.ts`; its wording and its one-reload guard are
 * the Hub's own, so this is the minimum Grove needs, not a copy of it.)
 */
class GroveModuleUnavailable extends Error {
  override readonly name = "GroveModuleUnavailable";
  constructor(options: ErrorOptions) {
    super("Grove code could not load", options);
  }
}

/** A lazily loaded component whose failed download becomes a nameable failure. */
export function lazyGroveModule<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
) {
  // Preparation overlaps a download with data reads. Keep failures for the
  // rendering boundary, including when preparation finishes before mounting.
  let preparation:
    | Promise<
        | { component: ComponentType<Props> }
        | { failure: GroveModuleUnavailable }
      >
    | undefined;
  const prepare = () =>
    (preparation ??= load().then(
      (component) => ({ component }),
      (cause: unknown) => ({ failure: new GroveModuleUnavailable({ cause }) }),
    ));
  const component = lazy(async () => {
    const result = await prepare();
    if ("failure" in result) throw result.failure;
    return { default: result.component };
  });
  return Object.assign(component, {
    preload: () => {
      void prepare();
    },
  });
}

const downloadFailure =
  /failed to fetch|importing a module script failed|error loading dynamically imported module|load failed|networkerror/iu;

/**
 * Why a lost module did not download, in plain words. The browser's own
 * message names the chunk's URL, which a person cannot use, so a known fetch
 * failure becomes its likely causes and anything else keeps its message with
 * its URLs and file paths removed.
 */
export function lostModuleReason(error: Error, online: boolean): string {
  if (!online) return "you're offline";
  const cause = error.cause;
  // HTML served where a chunk should be: a deploy retired the chunk.
  if (cause instanceof SyntaxError) return "Grove was updated";
  const message = cause instanceof Error ? cause.message : "";
  if (downloadFailure.test(message))
    return "your network dropped or changed, or Grove was updated";
  const plain = message
    .replace(/https?:\/\/\S+/gu, "")
    .replace(/\S+\.m?js\b/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/\s+(?:at|from|in)$/u, "")
    .replace(/[:.\s]+$/u, "");
  return plain === "" ? "the download failed" : plain;
}

/**
 * Says why Grove's code did not load, with Reload, where the failed lazy load
 * would otherwise unmount the whole frame to a blank one. Any other failure
 * goes on up to whoever handled it before.
 */
const noFailure: Error | null = null;

export class ModuleLoadBoundary extends Component<
  { children: ReactNode; label?: string },
  { failure: Error | null }
> {
  override state = { failure: noFailure };

  static getDerivedStateFromError(failure: Error) {
    return { failure };
  }

  override render(): ReactNode {
    const { failure } = this.state;
    if (failure === null) return this.props.children;
    if (!(failure instanceof GroveModuleUnavailable)) throw failure;
    return (
      <Alert
        tone="error"
        role="alert"
        description={`${this.props.label ?? "Grove"} could not load: ${lostModuleReason(failure, globalThis.navigator.onLine)}.`}
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              globalThis.location.reload();
            }}
          >
            Reload
          </Button>
        }
      />
    );
  }
}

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
