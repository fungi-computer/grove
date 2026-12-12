import { AgentHead, ShiitakeAvatar } from "./agent-head.js";
import type { AppAgent } from "@fungi.computer/agar/agents";
import {
  STATUS_DELAY_MS,
  useShowAfter,
} from "@fungi.computer/caps/lib/show-after";

/**
 * Grove's one loading state: a head, thinking. Once the Agent is known the head
 * is its own; before that (the directory is still loading) it is Shiitake the
 * mascot, the same Sprite character. It keeps its room from the first frame
 * but says nothing for the first second, so a quick open never flashes it.
 */
export function HeadLoading({ agent }: { agent?: AppAgent | undefined }) {
  const shown = useShowAfter(true, { delayMs: STATUS_DELAY_MS });
  return (
    <div
      className="m-auto flex flex-col items-center gap-sm text-center transition-opacity duration-150 motion-reduce:transition-none"
      style={{ opacity: shown ? 1 : 0 }}
      aria-hidden={!shown}
      data-head-loading
      role="status"
    >
      {!shown ? (
        <span className="size-[72px] shrink-0" />
      ) : agent === undefined ? (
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
      <p className="text-sm text-dim">Opening conversation…</p>
    </div>
  );
}
