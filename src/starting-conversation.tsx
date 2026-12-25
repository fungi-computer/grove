import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { correlationKey } from "@fungi.computer/cairn";
import type { AppAgent } from "@fungi.computer/agar/agents";
import {
  ComposerShell,
  useComposerTextareaSize,
} from "@fungi.computer/parakeet";
import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import { SendAction } from "@fungi.computer/caps/components/send-action";
import { Textarea } from "@fungi.computer/caps/components/textarea";
import {
  openingTarget,
  shownConversation,
  type ConversationTarget,
  type ViewState,
  type ConversationCodeUnavailable,
} from "@fungi.computer/parakeet/conversation-view";

/**
 * What a person types into a conversation whose Session is still being
 * created. The ref lets the host that settles the creation read the latest
 * text without waiting for a render.
 */
export function useStartingDraft() {
  const latest = useRef("");
  const [draft, setDraft] = useState("");
  const change = useCallback((text: string) => {
    latest.current = text;
    setDraft(text);
  }, []);
  const read = useCallback(() => latest.current, []);
  const clear = useCallback(() => {
    latest.current = "";
    setDraft("");
  }, []);
  return { draft, change, read, clear };
}

export const sameTarget = (
  a: ConversationTarget | null,
  b: ConversationTarget | null,
): boolean =>
  a !== null &&
  b !== null &&
  a.agentId === b.agentId &&
  a.sessionId === b.sessionId;

/** A draft meant for one conversation: no other conversation may take it. */
export type TargetedDraft = Readonly<{
  requestId: string;
  text: string;
  target?: ConversationTarget | undefined;
  send?: boolean;
}>;

/** The draft the open conversation may take, or null when it is for another. */
export function draftFor(
  draft: TargetedDraft | null,
  open: ConversationTarget | null,
): TargetedDraft | null {
  if (draft === null) return null;
  return draft.target === undefined || sameTarget(draft.target, open)
    ? draft
    : null;
}

type Handoff = Readonly<{ target: ConversationTarget; requestId: string }>;

/**
 * The starting pane stays up from the moment a person starts a conversation
 * until the created composer's first render accepts its draft, including an
 * empty draft. Session readiness alone must not replace the input with a loader.
 *
 * - `begin` is called through {@link handOffCreated}, with the created target.
 * - `handedOver` is the draft the opened conversation takes; its host calls
 *   `settle` once the composer has it.
 * - If the new Session fails to open, `onFailed` gets the text and the
 *   conversation the person lands on (if any); the host's existing open-error
 *   surface already names the cause, so nothing here reports it again.
 * - Only a hand-off that was actually opening can fail to open: a stale error
 *   left by another choice never moves the draft.
 */
export function useStartHandoff({
  state,
  error,
  draft,
  onFailed,
}: {
  state: ViewState;
  error: string | ConversationCodeUnavailable | null;
  draft: ReturnType<typeof useStartingDraft>;
  onFailed: (text: string, returnedTo: ConversationTarget | null) => void;
}) {
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const opening = openingTarget(state);
  const open = shownConversation(state);
  const waiting = handoff !== null && sameTarget(opening, handoff.target);
  const arrived = handoff !== null && sameTarget(open, handoff.target);
  const { draft: pendingText, read, clear } = draft;
  // Keep the text live until the destination composer accepts this request.
  const handedOver = useMemo<TargetedDraft | null>(() => {
    if (!arrived) return null;
    return pendingText.trim() === ""
      ? null
      : {
          requestId: handoff.requestId,
          text: pendingText,
          target: handoff.target,
        };
  }, [arrived, handoff, pendingText]);
  const settle = useCallback(() => {
    clear();
    setHandoff(null);
  }, [clear]);
  // Set the first time this hand-off's Session is seen opening.
  const wasOpening = useRef(false);
  useEffect(() => {
    if (handoff === null) {
      wasOpening.current = false;
      return;
    }
    if (waiting) wasOpening.current = true;
    if (!arrived && !waiting && state.creating === null) {
      // Another choice took over, or the new Session failed to open.
      const text = read();
      if (wasOpening.current && error !== null && text.trim() !== "") {
        // With no conversation to give the text to, it stays in this box.
        if (open !== null) {
          onFailed(text, open);
          clear();
        }
      }
      setHandoff(null);
    }
  }, [
    arrived,
    clear,
    error,
    handoff,
    onFailed,
    open,
    read,
    state.creating,
    waiting,
  ]);
  const begin = useCallback((target: ConversationTarget | null) => {
    setHandoff(
      target === null ? null : { target, requestId: correlationKey() },
    );
  }, []);
  return {
    showStarting: state.creating?.cause === "person" || waiting,
    /** Grove is making the first conversation itself; nothing else is chosen. */
    startingItself:
      state.creating?.cause === "auto" && open === null && opening === null,
    awaitingComposer: arrived,
    begin,
    handedOver,
    settle,
  };
}

/**
 * Tell the view a created Session exists. The hand-off must commit first and
 * in the same render as the view's change, or one frame shows the old
 * conversation and the starting composer remounts: both updates are applied
 * synchronously, hand-off first.
 */
export function handOffCreated<T>(
  begin: (target: ConversationTarget | null) => void,
  target: ConversationTarget,
  place: () => T,
): T {
  flushSync(() => {
    begin(target);
  });
  return place();
}

/**
 * The new conversation as soon as a person starts it: an empty timeline under
 * the opening treatment and a composer that already takes the draft. Send
 * waits for the Session; the draft then moves into the Session's own
 * composer, and a failed start returns it to the person.
 */
export function StartingConversation({
  agent,
  draft,
  onDraft,
  autoFocus = false,
  waiting = false,
}: {
  agent?: AppAgent | undefined;
  draft: string;
  onDraft: (text: string) => void;
  autoFocus?: boolean | undefined;
  /** The pane's own loading line lies over this one: draw no second sign. */
  waiting?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useComposerTextareaSize(field, draft);
  return (
    <section
      className="inbox-conversation starting-conversation flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label="Conversation"
      aria-busy="true"
      data-starting-conversation
    >
      <div className="flex min-h-0 flex-1" aria-hidden="true">
        {waiting ? null : (
          <Skeleton className="m-auto block h-4 w-36 motion-reduce:animate-none" />
        )}
      </div>
      <div className="chat-composer">
        <ComposerShell
          aria-label="Message composer"
          input={
            <Textarea
              ref={field}
              aria-label="Message"
              autoFocus={autoFocus}
              className="font-sans text-base-content"
              placeholder={
                agent === undefined
                  ? "Message agent…"
                  : `Message ${agent.name}…`
              }
              rows={1}
              value={draft}
              onChange={(event) => {
                onDraft(event.target.value);
              }}
            />
          }
          row={{
            controls: (
              <>
                <Skeleton className="block h-6 w-24 motion-reduce:animate-none" />
                <span className="sr-only" role="status">
                  Starting…
                </span>
              </>
            ),
            items: [],
            openId: null,
            onOpenChange: () => undefined,
            action: (
              <SendAction aria-label="Send message" disabled state="empty" />
            ),
          }}
        />
      </div>
    </section>
  );
}
