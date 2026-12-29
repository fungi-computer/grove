import type { AgentActivityPhase, AppRoot } from "@fungi.computer/agar";
import { useComposer, useStatus } from "@fungi.computer/parakeet";
import { useEffect, useRef, useState } from "react";
import { chatPhase, TYPING_HOLD_MS, unseenChat } from "./chat-activity.js";

function reportFailed(cause: unknown) {
  console.error("Grove could not report what the chat is doing", cause);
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
 * phase. Mount it keyed by Session: another chat starts unseen.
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
  const typing = useTyping(draft);
  const memory = useRef(unseenChat);
  const reported = useRef<AgentActivityPhase | null>(null);
  useEffect(
    () => () => {
      reported.current = null;
      void ui.reportAgentActivity?.(null).catch(reportFailed);
    },
    [ui, agentId, sessionId],
  );
  const view = viewState.kind;
  useEffect(() => {
    const next = chatPhase(memory.current, {
      status,
      view,
      failure,
      typing,
      waitingOnYou,
    });
    memory.current = next.memory;
    if (next.phase === reported.current) return;
    reported.current = next.phase;
    if (next.phase === "typing" || next.phase === "sending")
      opening.used(agentId, sessionId);
    void ui
      .reportAgentActivity?.({
        agentId,
        sessionId,
        phase: next.phase,
        chosen: opening.chosen(agentId, sessionId),
      })
      .catch(reportFailed);
  }, [
    ui,
    agentId,
    sessionId,
    status,
    view,
    failure,
    typing,
    waitingOnYou,
    opening,
  ]);
  return null;
}
