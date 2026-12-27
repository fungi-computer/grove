import { z } from "zod";
import { createSessionClient } from "@fungi.computer/session-wire";
import { decodeClientSessionCommandRequest } from "@fungi.computer/session-wire/client-boundary";
import { eventSourceFor } from "@fungi.computer/parakeet/conversation-opening";
import type {
  Session,
  SessionFrame,
  SessionMessage,
  SessionSnapshot,
} from "@fungi.computer/session-wire";
import {
  idleActivity,
  runningActivity,
} from "@fungi.computer/parakeet-testing";
import {
  sessionSnapshot,
  sessionFrame,
} from "../../../packages/parakeet/test/fixtures/session.fixture.js";
import { setupOpener } from "./setup-opener.fixture.js";

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
const question = {
  id: "purpose",
  header: "Purpose",
  question: "What brings you here?",
  options: [
    { label: "Explore together", description: "Find something useful to try." },
    { label: "Plan a project", description: "Start with a project." },
  ],
};
/** Setup's one question card: the name offer, after the first result. */
const setupQuestion = {
  id: "agent_name",
  header: "Name",
  question: "Choose a name for me",
  options: [
    { label: "Keep Shiitake", description: "Keep my current name." },
    { label: "Sketch", description: "Use this name." },
    { label: "Biscuit", description: "Use this name." },
  ],
};
const setupLine =
  "I made your picture and saved how you like to work. One last thing.";
const input = z.object({
  stage: z.string().optional(),
  answer: z.unknown().optional(),
});

/** A Hub Session's question projection and event feed, through Grove's ordinary client. */
export function parkedAnswerSession(
  base: Session,
  setup?: Readonly<{ sessionId: string; prompts: () => number }>,
): Session {
  const sessionId = setup?.sessionId ?? "gardener-1";
  const hub = new URLSearchParams(globalThis.location.search).get("hub");
  if (hub)
    return createSessionClient({
      baseUrl: hub,
      eventSource: eventSourceFor(globalThis.fetch),
    }).session(sessionId);
  const live =
    setup !== undefined ||
    new URLSearchParams(globalThis.location.search).has("live");
  const longReply = new URLSearchParams(globalThis.location.search).has(
    "longReply",
  );
  const phased = new URLSearchParams(globalThis.location.search).has("phased");
  let commandId = live ? "setup" : "answer-command";
  const assistant = (
    id: string,
    sequence: number,
    text: string,
    tool = false,
  ): SessionMessage & {
    value: Extract<SessionMessage["value"], { role: "assistant" }>;
  } => ({
    id,
    commandId,
    sequence,
    value: {
      role: "assistant",
      api: "pi",
      provider: "faux",
      model: "faux",
      usage,
      timestamp: sequence,
      stopReason: tool ? "toolUse" : "stop",
      content: [
        { type: "text", text },
        ...(tool
          ? [
              {
                type: "toolCall" as const,
                id: `${id}-tool`,
                name: "execute",
                arguments: { code: "return 1;" },
              },
            ]
          : []),
      ],
    },
  });
  const asked = setup ? setupQuestion : question;
  const answeredOutcome = {
    askId: "ask-1",
    status: "answered" as const,
    answers: { [asked.id]: { selected: [asked.options[0].label] } },
  };
  const closedOutcome = live
    ? { ...answeredOutcome, toolCallId: "setup-tool" }
    : answeredOutcome;
  const goalStartedAt = Date.now();
  /** The Hub's own setup goal, live for as long as setup is under way. */
  const setupGoal = {
    "botanical-session-goal": {
      status: "running" as const,
      revision: "sha256:setup-goal",
      catalog: {
        protocol: "whistle.catalog/v1",
        commands: [{ id: "goal", title: "Goal", category: "Conversation" }],
      },
      value: {
        goal: {
          kind: "setup",
          revision: "run:setup",
          objective: "Finish this Team's first conversation",
          label: "Setup",
          state: "active",
          startedAt: goalStartedAt,
          pauseCause: null,
        },
        ended: [],
        omitted: 0,
      },
    },
  };
  const questionSlot = (answered: boolean) => ({
    "botanical-session-question": {
      status: "running" as const,
      revision: `sha256:${answered ? "answered" : "open"}`,
      catalog: {
        protocol: "whistle.catalog/v1",
        commands: [
          { id: "answerFlow", title: "Answer", category: "Conversation" },
        ],
      },
      value: {
        asks: answered
          ? []
          : [
              {
                askId: "ask-1",
                toolCallId: "setup-tool",
                questions: [asked],
                status: live ? "live" : "parked",
                createdAt: 1,
                expiresAt: null,
              },
            ],
        closed: answered ? [closedOutcome] : [],
      },
    },
  });
  const slots = (answered: boolean): SessionSnapshot["extensions"] =>
    setup
      ? { ...questionSlot(answered), ...setupGoal }
      : questionSlot(answered);
  const result = (
    id: string,
    sequence: number,
    toolCallId: string,
  ): SessionMessage => ({
    id,
    commandId,
    sequence,
    value: {
      role: "toolResult",
      toolCallId,
      toolName: "execute",
      content: [{ type: "text", text: "Done" }],
      isError: false,
      timestamp: sequence,
    },
  });
  let running = runningActivity({ queue: { state: "running", commandId } });
  let snapshot = sessionSnapshot({
    sessionId,
    extensions: slots(false),
    activity: live ? running : idleActivity,
    terminals: live ? [] : [{ commandId: "setup", outcome: "completed" }],
    attention: [
      {
        id: "waiting-goal",
        extensionId: "botanical-session-goal",
        kind: "goal-waiting",
        summary: "Waiting for the setup answer",
        since: 1,
        inbox: false,
      },
      {
        id: "ask-1",
        extensionId: "botanical-session-question",
        kind: "question",
        summary: asked.question,
        since: 1,
      },
    ],
    messages: [
      {
        id: "setup-user",
        sequence: 1,
        commandId: "setup",
        value: { role: "user", content: "Hello", timestamp: 1 },
      },
      {
        ...assistant(
          "setup",
          2,
          setup
            ? setupLine
            : "First I would like to know what brings you here.",
          true,
        ),
        commandId: "setup",
      },
      ...(live
        ? []
        : [{ ...result("park-result", 3, "setup-tool"), commandId: "setup" }]),
    ],
  });
  const questionAttention = snapshot.attention;
  if (setup)
    snapshot = sessionSnapshot({
      sessionId,
      activity: idleActivity,
      messages: [setupOpener],
    });
  let activated = setup === undefined;
  let decisionPending = false;
  let releaseDecision: (() => void) | undefined;
  const gateDecision =
    setup !== undefined &&
    new URLSearchParams(globalThis.location.search).has("gateDecision");
  const decisionAcknowledgment = gateDecision
    ? new Promise<void>((resolve) => {
        releaseDecision = resolve;
      })
    : Promise.resolve();
  const watchers = new Set<(frame: SessionFrame) => void>();
  const push = (frame: SessionFrame) => {
    if (frame.kind === "update")
      snapshot = {
        ...snapshot,
        messages: [...snapshot.messages, ...frame.messages],
        terminals: [...snapshot.terminals, ...frame.terminals],
        pending: frame.pending,
        activity: frame.activity,
        extensions: frame.extensions,
        attention: frame.attention,
      };
    for (const receive of watchers) receive(frame);
  };
  let answered = false;
  const update = (messages: readonly SessionMessage[], done = false) =>
    sessionFrame({
      kind: "update",
      delivery: "live",
      cursor: null,
      messages,
      pending: { total: 0, prompts: [], hasMore: false },
      extensions: slots(true),
      activity: done ? idleActivity : running,
      terminals: done ? [{ commandId, outcome: "completed" }] : [],
    });
  const progress = (messageId: string, text: string) =>
    sessionFrame({
      kind: "progress",
      activity: running,
      progress: {
        messageId,
        revision: 1,
        text: { offset: 0, append: text },
        thinking: { offset: 0, append: "" },
      },
    });
  const preamble = "I'll tailor Fungi to how you want to use it.";
  const final = "Your workspace is ready. Let's explore together.";
  const followUpFrames = () => {
    const finalMessage = assistant("final", 1000, final);
    if (phased)
      finalMessage.value.content = [
        {
          type: "text",
          text: "A private draft before the final answer.",
          textSignature: JSON.stringify({
            v: 1,
            id: "final",
            phase: "commentary",
          }),
        },
        {
          type: "text",
          text: "**Your workspace is ready.** Let's explore together.",
          textSignature: JSON.stringify({
            v: 1,
            id: "final",
            phase: "final_answer",
          }),
        },
      ];
    return [
      progress("preamble", preamble),
      update([assistant("preamble", 5, preamble, true)]),
      update([
        result("follow-result", 6, "preamble-tool"),
        ...(longReply
          ? Array.from({ length: 40 }, (_, index) => [
              assistant(
                `detail-${String(index)}`,
                10 + index * 2,
                `Completed check ${String(index + 1)} and continued preparing your workspace.`,
                true,
              ),
              result(
                `result-${String(index)}`,
                11 + index * 2,
                `detail-${String(index)}-tool`,
              ),
            ]).flat()
          : []),
      ]),
      progress("final", final),
      update([finalMessage], true),
    ];
  };
  let frames: SessionFrame[] | undefined;
  let step = 0;
  Reflect.set(globalThis, "parkedAnswer", {
    read: () => snapshot,
    step: () => {
      if (!answered) throw new Error("Answer the card first");
      const pending = (frames ??= followUpFrames());
      if (step >= pending.length) return false;
      const frame = pending[step++];
      push(frame);
      return true;
    },
  });
  if (setup)
    Reflect.set(globalThis, "setupQuestionFixture", {
      read: () => snapshot,
      prompts: setup.prompts,
      decisionPending: () => decisionPending,
      releaseDecision: () => {
        if (!releaseDecision)
          throw new Error("Decision gate was not requested");
        releaseDecision();
      },
    });
  const logicalSession: Session = {
    ...base,
    read: () => Promise.resolve(snapshot),
    extension: () => ({
      call: async (_command, args) => {
        const parsed = input.parse(args);
        if (parsed.stage !== "decision")
          return Promise.resolve({
            type: "prompt",
            prompt: {
              type: "decision",
              message: asked.question,
              options: asked.options.map(({ label, description }) => ({
                label,
                value: label,
                description,
              })),
              other: {
                label: "Other…",
                placeholder: "Write your own answer",
                maxLength: 4_000,
              },
            },
            next: { arguments: { stage: "decision" }, answer: "answer" },
          });
        decisionPending = true;
        await decisionAcknowledgment;
        decisionPending = false;
        answered = true;
        const messages: SessionMessage[] = live
          ? [result("answer-result", 4, "setup-tool")]
          : [
              {
                id: "answer-user",
                sequence: 4,
                commandId,
                origin: {
                  extensionId: "botanical-session-question",
                  correlation: "ask-1",
                },
                value: {
                  role: "user",
                  content: "Question answered",
                  timestamp: 4,
                },
              },
            ];
        push(update(messages));
        if (setup) for (const frame of followUpFrames()) push(frame);
        return Promise.resolve({ type: "done" });
      },
    }),
  };
  const fetcher: typeof globalThis.fetch = async (resource, init) => {
    const request = new Request(resource, init);
    const path = new URL(request.url).pathname;
    if (path.endsWith("/events")) {
      let receive: ((frame: SessionFrame) => void) | undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const encode = (
            event: "snapshot" | "frame",
            value: SessionSnapshot | SessionFrame,
          ) =>
            new TextEncoder().encode(
              `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`,
            );
          controller.enqueue(encode("snapshot", snapshot));
          receive = (frame) => {
            controller.enqueue(encode("frame", frame));
          };
          watchers.add(receive);
          request.signal.addEventListener(
            "abort",
            () => {
              if (receive) watchers.delete(receive);
              controller.close();
            },
            { once: true },
          );
        },
        cancel() {
          if (receive) watchers.delete(receive);
        },
      });
      return new Response(body, {
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (path.endsWith("/command")) {
      const decoded = decodeClientSessionCommandRequest(await request.json());
      if (decoded._tag === "Failure")
        throw new Error("Invalid fixture Session command");
      const command = decoded.success.command;
      if (setup && command.type === "prompt") {
        const accepted = await base.command(command);
        if (!activated) {
          const admitted = await base.read();
          const user = admitted.messages.find(
            (message) =>
              message.commandId === accepted.commandId &&
              message.value.role === "user",
          );
          if (!user)
            throw new Error(
              "The person's first reply has no native user message",
            );
          activated = true;
          commandId = accepted.commandId;
          running = runningActivity({ queue: { state: "running", commandId } });
          push(
            sessionFrame({
              kind: "update",
              delivery: "live",
              cursor: null,
              pending: { total: 0, prompts: [], hasMore: false },
              terminals: [],
              messages: [
                user,
                assistant("setup", user.sequence + 1, setupLine, true),
              ],
              extensions: slots(false),
              activity: running,
              attention: questionAttention,
            }),
          );
        }
        return Response.json(accepted);
      }
      const reply = await base.command(command);
      return reply === undefined
        ? new Response(null, { status: 204 })
        : Response.json(reply);
    }
    if (path.endsWith("/model-preference"))
      return Response.json(await base.modelPreference.read());
    if (path.endsWith("/pending/latest"))
      return Response.json(await base.latestPending());
    const parts = path.split("/");
    const extensionAt = parts.indexOf("extensions");
    if (extensionAt >= 0) {
      const extensionId = decodeURIComponent(parts[extensionAt + 1]);
      const command = decodeURIComponent(parts[extensionAt + 3]);
      const args = z.json().parse(await request.json());
      const extension =
        extensionId === "botanical-session-question"
          ? logicalSession.extension(extensionId)
          : base.extension(extensionId);
      return Response.json(await extension.call(command, args));
    }
    if (path.endsWith(`/sessions/${sessionId}`))
      return Response.json(await logicalSession.read());
    throw new Error(`Unexpected fixture request: ${request.method} ${path}`);
  };
  const client = createSessionClient({
    baseUrl: "https://hub.fixture.test/agent",
    fetch: fetcher,
    eventSource: eventSourceFor(fetcher),
  });
  return client.session(sessionId);
}
