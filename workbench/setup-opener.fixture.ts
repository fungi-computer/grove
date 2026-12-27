import { agentLineMeta } from "@fungi.computer/agar/agents";
import type { SessionMessage } from "@fungi.computer/session-wire";

const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

/**
 * What a new Team's first conversation already holds when Grove opens it: the
 * line the host wrote as the starter Agent, with no turn behind it.
 */
export const setupOpener = {
  id: "setup-opener",
  sequence: 1,
  commandId: null,
  meta: agentLineMeta({ id: "shiitake", name: "Shiitake" }),
  value: {
    role: "assistant",
    api: "operator",
    provider: "operator",
    model: "operator",
    content: [
      { type: "text", text: "Hi, I'm Shiitake. What would you like to make?" },
    ],
    stopReason: "stop",
    timestamp: 1,
    usage: { ...zero, totalTokens: 0, cost: zero },
  },
} satisfies SessionMessage;
