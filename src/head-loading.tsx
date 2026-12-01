import { AgentHead, ShiitakeAvatar } from "./agent-head.js";
import type { AppAgent } from "@fungi.computer/agar/agents";
import { useFloatingChat } from "./floating-chat.js";

/**
 * The widget's one loading state: a head, thinking, where the greeting's head
 * will sit, so it turns into "Hi, I’m Shiitake" in place. Once the Agent is
 * known the head is its own, the same one the greeting draws, so nothing
 * changes colour; before that (the directory is still loading) it is
 * Shiitake the mascot, the same Sprite character.
 */
export function HeadLoading({
  agent,
  message,
  showHead = true,
}: {
  agent?: AppAgent | undefined;
  message: string;
  showHead?: boolean;
}) {
  const floating = useFloatingChat();
  return (
    <div
      className="m-auto flex flex-col items-center gap-sm text-center"
      data-head-loading
      role="status"
    >
      {floating || !showHead ? null : agent === undefined ? (
        <ShiitakeAvatar
          className="chat-gill-hero size-[72px] shrink-0"
          state={{ activity: "thinking", expression: "normal" }}
        />
      ) : (
        <AgentHead
          activity="thinking"
          avatar={agent.avatar}
          className="chat-gill-hero"
          name={agent.name}
          size={72}
        />
      )}
      <p className="text-sm text-dim">{message}</p>
    </div>
  );
}
