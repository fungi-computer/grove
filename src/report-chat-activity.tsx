import type {
  AgentActivity,
  AgentActivityPhase,
  AppRoot,
} from "@fungi.computer/agar";
import {
  useComposer,
  useParakeetInteractions,
  useStatus,
  useUnsentPrompts,
  type ApprovalCardController,
} from "@fungi.computer/parakeet/headless";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  approvalBusy,
  chatBusy,
  chatPhase,
  TYPING_HOLD_MS,
  unseenChat,
} from "./chat-activity.js";

function reportFailed(cause: unknown) {
  console.error("Grove could not report what the chat is doing", cause);
}

/** The queue owns membership; each existing card owns its edits and answer. */
function useApprovalBusy(cards: readonly ApprovalCardController[]): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = cards.map((card) => card.subscribe(listener));
      return () => {
        for (const stop of stops) stop();
      };
    },
    [cards],
  );
  const read = useCallback(
    () => cards.some((card) => approvalBusy(card.snapshot().state)),
    [cards],
  );
  return useSyncExternalStore(subscribe, read);
}

/** Whether the person edited the draft in the last moments. */
function useTyping(draft: string): boolean {
  const [typing, setTyping] = useState(false);
  const previous = useRef(draft);
  useEffect(() => {
    if (draft === previous.current) return;
    previous.current = draft;
    // An emptied box is a send or a clear, not typing.
    setTyping(draft !== "");
    if (draft === "") return;
    const quiet = setTimeout(() => {
      setTyping(false);
    }, TYPING_HOLD_MS);
    return () => {
      clearTimeout(quiet);
    };
  }, [draft]);
  return typing;
}

/** Whether the person opened a chat, which only the list that opened it knows. */
export type ChatOpening = Readonly<{
  chosen: (agentId: string, sessionId: string) => boolean;
  /** The person typed or sent here, so this chat is theirs now. */
  used: (agentId: string, sessionId: string) => void;
}>;

/**
 * Tell the host what the conversation in view is doing, on each change of
 * phase or close-safety. Mount it keyed by Session: another chat starts unseen.
 */
export function ReportChatActivity({
  ui,
  agentId,
  sessionId,
  waitingOnYou,
  opening,
}: Readonly<{
  ui: Pick<AppRoot["ui"], "reportAgentActivity">;
  agentId: string;
  sessionId: string;
  waitingOnYou: boolean;
  opening: ChatOpening;
}>): null {
  const { status, viewState } = useStatus();
  const { draft, failure } = useComposer();
  const unsent = useUnsentPrompts();
  const interactions = useParakeetInteractions();
  const interaction = useSyncExternalStore(
    interactions.subscribe,
    interactions.snapshot,
  );
  const approvalInUse = useApprovalBusy(interaction.approvals.cards);
  const typing = useTyping(draft);
  const memory = useRef(unseenChat);
  const reported = useRef<{
    phase: AgentActivityPhase;
    busy: boolean | undefined;
  } | null>(null);
  useEffect(
    () => () => {
      reported.current = null;
      void ui.reportAgentActivity?.(null).catch(reportFailed);
    },
    [ui, agentId, sessionId],
  );
  const view = viewState.kind;
  useEffect(() => {
    const facts = {
      status,
      view,
      failure,
      typing,
      waitingOnYou,
    };
    const next = chatPhase(memory.current, facts);
    memory.current = next.memory;
    // Waiting wins the face's priority, not the right to interrupt real work.
    // Only an approval-only wait with no input is eligible to move.
    const busy =
      next.phase === "waiting"
        ? chatBusy(facts, draft !== "" || unsent.length > 0) ||
          approvalInUse ||
          interaction.approvals.cards.length === 0 ||
          interaction.awaiting.items.length > 0 ||
          interaction.open !== undefined
        : undefined;
    if (
      next.phase === reported.current?.phase &&
      busy === reported.current.busy
    )
      return;
    reported.current = { phase: next.phase, busy };
    if (next.phase === "typing" || next.phase === "sending")
      opening.used(agentId, sessionId);
    const activity: AgentActivity & { busy?: boolean } = {
      agentId,
      sessionId,
      phase: next.phase,
      chosen: opening.chosen(agentId, sessionId),
    };
    if (busy !== undefined) activity.busy = busy;
    void ui.reportAgentActivity?.(activity).catch(reportFailed);
  }, [
    ui,
    agentId,
    sessionId,
    status,
    draft,
    view,
    failure,
    typing,
    waitingOnYou,
    opening,
    unsent.length,
    interaction,
    approvalInUse,
  ]);
  return null;
}
