import type {
  Accepted,
  CancelResult,
  PromptCommand,
  SessionActivity,
  SessionFrame,
  SessionMessage,
  SessionPendingPrompt,
  SessionSnapshot,
} from "@fungi.computer/session-wire";
import {
  idleActivity,
  queuedActivity,
  runningActivity,
} from "@fungi.computer/parakeet-testing";

/** When each owner fact arrives, in milliseconds after the person sends. */
type SendTiming = Readonly<{
  accepted: number;
  queued: number;
  /** The Agent takes the message. */
  taken: number;
  firstWords: number;
  done: number;
  /** A turn is already running when the message is sent, and ends at `taken`. */
  behindTurn?: true;
  /** The Agent is on other work, and the message waits until `taken`. */
  occupied?: true;
  /** The turn ends with no reply at all. */
  silent?: true;
}>;

const timings = {
  fast: { accepted: 40, queued: 60, taken: 140, firstWords: 260, done: 380 },
  slow: {
    accepted: 150,
    queued: 180,
    taken: 650,
    firstWords: 2600,
    done: 3600,
  },
  behind: {
    accepted: 40,
    queued: 60,
    taken: 1800,
    firstWords: 2200,
    done: 2900,
    behindTurn: true,
  },
  // A free Agent that takes two seconds to take the message.
  stuck: {
    accepted: 150,
    queued: 180,
    taken: 2200,
    firstWords: 2600,
    done: 3300,
  },
  // The turn ends early and says nothing.
  silent: {
    accepted: 40,
    queued: 60,
    taken: 100,
    firstWords: 0,
    done: 0,
    behindTurn: true,
    silent: true,
  },
  // The reply begins while the waiting words are still in their time.
  "reply-early": {
    accepted: 40,
    queued: 60,
    taken: 450,
    firstWords: 500,
    done: 1500,
    behindTurn: true,
  },
} satisfies Record<string, SendTiming>;

/**
 * `behind-450`: the running turn ends 450 ms after Send. `occupied-450`: the
 * Agent's other work does.
 */
function namedTiming(name: string | null): SendTiming {
  if (name === null || name === "fast") return timings.fast;
  if (
    name === "slow" ||
    name === "behind" ||
    name === "stuck" ||
    name === "silent" ||
    name === "reply-early"
  )
    return timings[name];
  const match = /^(behind|occupied)-(\d+)$/u.exec(name);
  if (match === null) throw new Error(`Unknown send timing ${name}`);
  const [, kind, ends] = match;
  const taken = Number(ends);
  const late = { taken, firstWords: taken + 400, done: taken + 700 };
  return kind === "behind"
    ? { ...timings.behind, ...late }
    : { accepted: 150, queued: 180, ...late, occupied: true };
}

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/**
 * One send as a Shiitake Session reports it: accepted, queued, taken, the
 * first words, then the durable reply. `?send=` names how long each step takes.
 */
export function sendPhases(
  history: SessionSnapshot,
  onTurn?: (state: "running" | "done", at: number) => void,
) {
  const timing = namedTiming(
    new URLSearchParams(globalThis.location.search).get("send"),
  );
  // Long enough to scroll, so a row that grows or shrinks moves the thread.
  const past: SessionSnapshot = {
    ...history,
    messages: Array.from({ length: 12 }, (_, turn) =>
      history.messages.map((message, index) => ({
        ...message,
        id: `past-${String(turn)}-${message.id}`,
        commandId: `past-${String(turn)}`,
        sequence: turn * history.messages.length + index + 1,
      })),
    ).flat(),
  };
  const earlier = "earlier-command";
  let snapshot: SessionSnapshot =
    timing.behindTurn === true
      ? {
          ...past,
          activity: runningActivity({
            queue: { state: "running", commandId: earlier },
          }),
        }
      : past;
  const frames: SessionFrame[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  const cancelled = new Set<string>();
  // Whether the reply opens with what the Agent thought.
  const asked = new URLSearchParams(globalThis.location.search);
  const thinks = asked.has("think");
  // Whether the reply goes on for several lines, one at a time.
  const lines = asked.has("lines");
  if (timing.behindTurn === true) onTurn?.("running", Date.now());
  const publish = (frame: SessionFrame) => {
    frames.push(frame);
    wake?.();
  };
  const update = (
    activity: SessionActivity,
    waiting: readonly SessionPendingPrompt[] = [],
    messages: readonly SessionMessage[] = [],
    ended?: string,
  ) => {
    const terminals =
      ended === undefined
        ? []
        : [
            {
              commandId: ended,
              outcome: "completed" as const,
              sequence: snapshot.messages.length + 100,
              diagnostic: null,
            },
          ];
    const pending = { total: waiting.length, hasMore: false, prompts: waiting };
    const cursor = `send:${String(frames.length)}:${String(Date.now())}`;
    snapshot = {
      ...snapshot,
      activity,
      pending,
      cursor,
      messages: [...snapshot.messages, ...messages],
      terminals: [...snapshot.terminals, ...terminals],
    };
    publish({
      kind: "update",
      delivery: "live",
      cursor,
      pending,
      messages,
      terminals,
      activity,
      extensions: snapshot.extensions,
      attention: [],
    });
  };
  const occupiedActivity = (commandId: string): SessionActivity => ({
    ...queuedActivity(commandId),
    queue: {
      state: "queued",
      commandId,
      runningWork: { phase: "running_tool" },
    },
  });
  const deliver = async (input: PromptCommand, commandId: string) => {
    const at = performance.now();
    const until = (moment: number) => wait(at + moment - performance.now());
    const running = runningActivity({
      queue: { state: "running", commandId },
    });
    const sequence = snapshot.messages.length + 200;
    await until(timing.queued);
    if (cancelled.has(commandId)) return;
    update(
      timing.behindTurn === true
        ? snapshot.activity
        : timing.occupied === true
          ? occupiedActivity(commandId)
          : queuedActivity(commandId),
      [
        {
          requestId: input.requestId,
          commandId,
          text: input.text,
          delivery: input.delivery,
        },
      ],
    );
    await until(timing.taken);
    if (cancelled.has(commandId)) return;
    onTurn?.("running", Date.now());
    update(
      running,
      [],
      [
        {
          id: `user-${commandId}`,
          sequence,
          commandId,
          requestId: input.requestId,
          value: { role: "user", content: input.text, timestamp: Date.now() },
        },
      ],
      timing.behindTurn === true ? earlier : undefined,
    );
    if (timing.silent === true) {
      update(idleActivity, [], [], commandId);
      onTurn?.("done", Date.now());
      return;
    }
    await until(timing.firstWords);
    const messageId = `reply-${commandId}`;
    const reply = "Start with the anemones along the wall.";
    const thought = thinks ? "Considering the light by the wall." : "";
    if (thinks) {
      publish({
        kind: "progress",
        progress: {
          messageId,
          revision: 1,
          text: { offset: 0, append: "" },
          thinking: { offset: 0, append: thought },
        },
        activity: running,
      });
      await wait(100);
    }
    publish({
      kind: "progress",
      progress: {
        messageId,
        revision: thinks ? 2 : 1,
        text: { offset: 0, append: reply },
        thinking: { offset: thought.length, append: "" },
      },
      activity: running,
    });
    let text = reply;
    if (lines)
      for (let line = 1; line <= 10; line += 1) {
        await wait(80);
        // A hard break: each frame adds one bare line, less than a row held.
        const append = `\\\nPlant ${String(line)} goes further along.`;
        publish({
          kind: "progress",
          progress: {
            messageId,
            revision: (thinks ? 2 : 1) + line,
            text: { offset: text.length, append },
            thinking: { offset: thought.length, append: "" },
          },
          activity: running,
        });
        text += append;
      }
    await until(timing.done);
    const answered = history.messages.find(
      ({ value }) => value.role === "assistant",
    );
    if (answered?.value.role !== "assistant")
      throw new Error("The send fixture needs an earlier reply");
    update(
      idleActivity,
      [],
      [
        {
          id: messageId,
          sequence: sequence + 1,
          commandId,
          value: {
            ...answered.value,
            content: [
              ...(thinks
                ? [{ type: "thinking" as const, thinking: thought }]
                : []),
              { type: "text", text },
            ],
            timestamp: Date.now(),
          },
        },
      ],
      commandId,
    );
    onTurn?.("done", Date.now());
  };
  async function* changes(): AsyncGenerator<SessionFrame> {
    while (!closed) {
      if (frames.length === 0)
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      while (frames.length > 0) {
        const frame = frames.shift();
        if (frame !== undefined) yield frame;
      }
    }
  }
  return {
    admit: async (input: PromptCommand): Promise<Accepted> => {
      const commandId = `sent-${input.requestId}`;
      void deliver(input, commandId);
      await wait(timing.accepted);
      return { status: "accepted", commandId };
    },
    /** Take a message back while the Agent has not read it. */
    cancel: (commandId: string): Promise<CancelResult> => {
      if (
        !snapshot.pending.prompts.some(
          (prompt) => prompt.commandId === commandId,
        )
      )
        return Promise.resolve({ status: "too_late", commandId });
      cancelled.add(commandId);
      update(idleActivity);
      return Promise.resolve({ status: "accepted", commandId });
    },
    read: () => Promise.resolve(snapshot),
    subscribe: changes,
    watch: () => {
      closed = false;
      return Promise.resolve({
        snapshot,
        changes: changes(),
        close: () => {
          closed = true;
          wake?.();
          return Promise.resolve();
        },
      });
    },
  };
}
