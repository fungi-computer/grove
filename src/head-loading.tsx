import { AgentHead, ShiitakeAvatar } from "./agent-head.js";
import type { AppAgent } from "@fungi.computer/agar/agents";

/**
 * Grove's one loading state: a head, thinking. Once the Agent is known the head
 * is its own; before that (the directory is still loading) it is Shiitake the
 * mascot, the same Sprite character.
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
  return (
    <div
      className="m-auto flex flex-col items-center gap-sm text-center"
      data-head-loading
      role="status"
    >
      {!showHead ? null : agent === undefined ? (
        <ShiitakeAvatar
          className="size-[72px] shrink-0"
          state={{ activity: "thinking", expression: "normal" }}
        />
      ) : (
        <AgentHead
          activity="thinking"
          avatar={agent.avatar}
          name={agent.name}
          size={72}
        />
      )}
      <p className="text-sm text-dim">{message}</p>
    </div>
  );
}
