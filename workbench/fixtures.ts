import { createPreviewCommands } from "@fungi.computer/agar-browser";
import { type Json } from "@fungi.computer/session-wire/extensions";
import { approvals } from "@fungi.computer/agar/approvals";
import {
  createSessionClient,
  AcceptedSchema,
  parseSessionSnapshot,
} from "@fungi.computer/session-wire";
import { homeContract } from "@fungi.computer/shiitake-extensions/home";
import { z } from "zod";
import { almanacContract } from "@fungi.computer/shiitake-extensions/almanac";
import type { SetupState } from "@fungi.computer/agar";
import {
  appFailureToError,
  homeInstructionsFailure,
} from "@fungi.computer/agar/failure";
import { seededAvatar } from "@fungi.computer/sprite/avatar";
import {
  AppError,
  inertHostNavigation,
  createCapabilityRegistry,
  type AppOpenRequest,
  type AppRoot,
  type ReadonlyStore,
} from "@fungi.computer/agar";
import { appsOpen } from "@fungi.computer/agar/apps";
import { appStorage } from "@fungi.computer/agar/storage";
import { createFixtureMemberStorage } from "./member-storage-fixture.js";
import type { GameSharePreview } from "../src/game-share-card.js";
import { printsPanelPng } from "./prints-panel-image.js";
import {
  originalPicturePng,
  originalVideoBytes,
} from "./chat-media-fixture.js";
import { computerReadFile } from "@fungi.computer/agar/computer";
import {
  agentAvatar,
  agentExtensions,
  agentInstructions,
  agentManage,
  agentList,
  agentRename,
  agentSessionRead,
  agentSessionWrite,
  agentStop,
  authorMeta,
  type AppAgent,
} from "@fungi.computer/agar/agents";
import type { MemberInboxSession } from "@fungi.computer/agar/inbox";
import { setupOpener } from "./setup-opener.fixture.js";
import {
  channelsRead,
  channelsPersonalManage,
  type AppWebsiteConversation,
} from "@fungi.computer/agar/channels";
import type {
  AbortCommand,
  Accepted,
  BranchCommand,
  CancelCommand,
  CancelResult,
  ForkCommand,
  ForkedSession,
  OperatorCommand,
  CompactCommand,
  TitleCommand,
  PromptCommand,
  SendNowCommand,
  SessionCommand,
  SessionFrame,
  SessionSnapshot,
  Session,
} from "@fungi.computer/session-wire";
import { type ModelPreference } from "@fungi.computer/session-wire/model-preference";
import {
  gardenCall,
  gardenExtensionId,
  gardenSlots,
  idleActivity,
  queuedActivity,
  runningActivity,
} from "@fungi.computer/parakeet-testing";
import {
  subagentsContract,
  SubagentsProjection,
} from "@fungi.computer/shiitake-extensions/subagents";
import * as Schema from "effect/Schema";
import type { InboxServices } from "../src/conversation.js";
import { createFixtureMemberInbox } from "./member-inbox-fixture.js";
import { replayLiveToolOutput } from "./live-tool-output-replay.js";
import { sendPhases } from "./send-phases.fixture.js";
import { createNoticeCenter } from "@fungi.computer/agar/notices";

/** The footer view of one conversation that sent work to two Agents and created a third. */
/** The user id a pre-fix Hub stamped as the author name of a member prompt. */
const staleAuthorId = "jKeZrFhfFDiUtMLhR1ow32AoCOeZpMNt";

const subagentSlots = {
  [subagentsContract.id]: {
    status: "running" as const,
    revision: "sha256:grove-subagents-fixture",
    catalog: {
      protocol: "whistle.catalog/v1" as const,
      commands: [
        {
          id: "agents",
          title: "Agents",
          category: "Conversation",
          description: "Show or hide this conversation's sub-agents",
        },
      ],
    },
    value: Schema.encodeSync(SubagentsProjection)({
      agents: [
        {
          agentId: "librarian",
          name: "Librarian",
          sessionId: "librarian-0",
          state: "working",
        },
        {
          agentId: "maker",
          name: "Maker",
          sessionId: "maker-0",
          state: "needs_you",
          attention: "Approve files.write",
        },
        {
          agentId: "scout",
          name: "Scout",
          sessionId: null,
          state: "idle",
        },
      ],
      more: 0,
      uncounted: 0,
      counts: {
        working: 1,
        waiting_on_agent: 0,
        needs_you: 1,
        idle: 1,
        failed: 0,
        unavailable: 0,
      },
      escalated: 0,
      waitingOn: [],
      escalatedBy: [],
      expanded: false,
    }),
  },
};

export const publishedGameFixture = {
  title: "Tiny Frog Hop",
  summary: "Hop between lily pads and collect fireflies in a tiny pond game.",
  coverUrl: null,
  shareUrl: "https://games.example.test/tiny-frog-hop",
} satisfies GameSharePreview;

/** A proof that installs this gate releases the slow-open answers itself. */
type SlowOpenGate = {
  answerStart?: () => void;
  historyAnswered: boolean;
  waitingReads: (() => void)[];
};
declare global {
  var groveSlowOpen: SlowOpenGate | undefined;
  /** The kinds of command a send-phases Session received. */
  var groveSentCommands: string[] | undefined;
  /** How long after a turn's end the member inbox reports it; absent, at once. */
  var groveInboxLagMs: number | undefined;
  /** A proof that installs this gate holds the Team's Computers until it releases them. */
  var groveSlowComputers: { release?: () => void } | undefined;
}
export type GroveScenario =
  | "home-switch"
  | "home-upgrade-failed"
  /** Gardener's Computer has no capacity until the person tries again. */
  | "instructions-refused"
  | "archive-app-refused"
  | "archive-unreadable"
  /** Gardener's Computer is still starting for the first reads. */
  | "instructions-starting"
  | "home-upgrade-pending"
  | "command-retry"
  | "queued-recall"
  | "queued-cancel"
  | "timeline"
  /** A reply with every kind of formatting a person copies out. */
  | "rich-reply"
  | "prints-panel"
  | "read-back-image"
  | "chat-media"
  | "websites"
  | "websites-held"
  | "websites-collision"
  | "inbox"
  /** A proof drives each turn itself, through `globalThis.groveTurn`. */
  | "controlled-turns"
  | "long-model"
  | "model-picker"
  | "runtime-thinking"
  | "safety-notice"
  | "seller-closed"
  | "thousand"
  | "start-failed"
  | "start-failed-open"
  | "start-slow-open"
  | "empty"
  | "starter"
  | "no-agents"
  | "unfunded"
  | "no-agent-access"
  | "loading"
  | "unavailable"
  | "inbox-retry"
  | "row-states"
  | "live"
  | "stable-inbox"
  | "two-frames"
  | "open-error"
  | "baseline-error"
  | "disconnected"
  | "published-game"
  | "owner-states"
  | "many-waiting"
  | "all-clear"
  | "conversation-answered-inbox-lag"
  | "conversation-empty"
  | "conversation-loading"
  | "conversation-unavailable"
  | "conversation-compacting"
  | "conversation-model-retry"
  | "conversation-model-failing"
  | "conversation-queued"
  | "conversation-failed"
  | "conversation-restarted"
  | "failed-turn-retry"
  | "credit-refused"
  | "admission-retry"
  | "conversation-interrupted"
  | "conversation-cancelled"
  | "subagents"
  | "almanac"
  | "fork"
  | "live-tool-output"
  /** Each step of one send, at the pace `?send=` names. */
  | "send-phases";

type ListState = "needs_you" | "running" | "errored" | "unseen";

/**
 * Owner states for the two-rail list scenarios, by Session. Every other settled
 * row in such a scenario was visited after it settled, so it is not unseen.
 */
const listStates = new Map<GroveScenario, ReadonlyMap<string, ListState>>([
  [
    "owner-states",
    new Map<string, ListState>([
      ["maker-0", "needs_you"],
      ["librarian-0", "errored"],
      ["gardener-0", "running"],
      ["gardener-2", "unseen"],
    ]),
  ],
  [
    "many-waiting",
    new Map<string, ListState>([
      ["gardener-1", "needs_you"],
      ["librarian-1", "needs_you"],
      ["maker-1", "needs_you"],
      ["maker-3", "needs_you"],
      ["librarian-0", "errored"],
      ["maker-0", "errored"],
      ["gardener-0", "running"],
      ["librarian-2", "running"],
      ["gardener-2", "unseen"],
      ["gardener-3", "unseen"],
      ["librarian-3", "unseen"],
      ["maker-2", "unseen"],
    ]),
  ],
  ["all-clear", new Map<string, ListState>()],
  ["stable-inbox", new Map<string, ListState>()],
  ["two-frames", new Map<string, ListState>()],
]);

type PreviewStatus = "idle" | "thinking" | "queued";

const titles = [
  "A planting plan for the courtyard",
  "Spring notes, collected",
  "Sketching the seed library",
  "The next small experiment",
  "A quiet corner for ferns",
  "The seed-library notes",
];

const store = <T>(initial: T) => {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    subscribe: (listener: (value: T) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update: (next: T) => {
      value = next;
      for (const listener of listeners) listener(value);
    },
  } satisfies { update(value: T): void } & ReadonlyStore<T>;
};
const unsupported = () =>
  Promise.reject(
    new Error("This local preview has no provider. No request was sent."),
  );

/**
 * The workbench provider owns the light/dark toggle and writes the active
 * theme on <body>. The fixture's host theme is that attribute, observed only
 * while something subscribes, so Grove can be reviewed in both.
 */
const workbenchTheme = () => {
  const read = () => globalThis.document.body.dataset.theme ?? "latte";
  return {
    get: read,
    subscribe: (listener: (value: string) => void) => {
      const observer = new MutationObserver(() => {
        listener(read());
      });
      observer.observe(globalThis.document.body, {
        attributeFilter: ["data-theme"],
        attributes: true,
      });
      return () => {
        observer.disconnect();
      };
    },
  } satisfies ReadonlyStore<string>;
};

type AdmissionCommand = PromptCommand | CompactCommand;
type UnrecordedCommand =
  AbortCommand | BranchCommand | OperatorCommand | TitleCommand;
type PreviewResult = Accepted | CancelResult | ForkedSession | undefined;

/**
 * The preview has no owner: it takes no commands, and its waiting work has
 * always "already started", so a cancel or Send now gets the owner's
 * typed too-late answer.
 */
function previewCommand(input: AdmissionCommand): Promise<Accepted>;
function previewCommand(
  input: CancelCommand | SendNowCommand,
): Promise<CancelResult>;
function previewCommand(input: UnrecordedCommand): Promise<undefined>;
function previewCommand(input: ForkCommand): Promise<ForkedSession>;
function previewCommand(input: SessionCommand): Promise<PreviewResult>;
function previewCommand(input: SessionCommand): Promise<PreviewResult> {
  return input.type === "cancel" || input.type === "send_now"
    ? Promise.resolve({ status: "too_late", commandId: input.commandId })
    : unsupported();
}

/**
 * The fork scenario's owner: a forked Session keeps the source's lineage from
 * its root through the chosen message, as Shiitake's `forkSessionAt` does.
 */
type PreviewFork = Readonly<{
  /** The transcript a forked Session already holds, when this is one. */
  kept: SessionSnapshot["messages"] | undefined;
  /** Commit a new Session from the kept lineage and name it. */
  create: (messages: SessionSnapshot["messages"]) => string;
}>;

/** Real Parakeet consumes this read-only Session; no replacement timeline. */
const richReply = `Here is the **courtyard plan**, _drafted_ from [your notes](https://example.com/notes). Run \`pnpm plan\` to redraw it.

- Ferns by the wall
- Moss under the bench

![Garden sketch](https://example.com/garden.png) at 9\u00a0am.

> Shade after 2pm.

| Bed | Plant |
| --- | --- |
| North | Fern |

\`\`\`ts
const beds = 2;
console.log(beds);
\`\`\``;

/**
 * The starter Agent's own look: not the default Shiitake's colors, so a
 * proof can tell the Agent's chosen avatar from a seeded one.
 */
const starterAgentAvatar = {
  ...seededAvatar("shiitake"),
  appearance: { cap: "#d9822b", capSpot: "#fbe3c4" },
};

function previewSession(
  sessionId: string,
  status: PreviewStatus,
  scenario: GroveScenario,
  onTurn?: (state: "running" | "done", at: number) => void,
  fork?: PreviewFork,
): Session {
  const admittedRequests = new Map<string, string>();
  const admittedWork = new Map<
    string,
    { text: string; delivery: string; images: unknown }
  >();
  const withdrawnRequests = new Set<string>();
  let chosenModel: ModelPreference | null = null;
  let gardenCalls = 0;
  const index = Number(sessionId.slice(sessionId.lastIndexOf("-") + 1));
  const publishedGame =
    scenario === "published-game" && sessionId === "gardener-1";
  // The ordinary reply preview carries a real catalog identity and nonzero
  // usage; opaque "auto" placeholders cannot prove the composer's readouts.
  const catalogReply = scenario === "inbox" && sessionId === "gardener-1";
  // The fake host owns its default just as the real acquisition owner does.
  const inheritedModel: ModelPreference =
    scenario === "model-picker" || scenario === "starter"
      ? { providerId: "@fungi", modelId: "openai/gpt-6-luna" }
      : catalogReply
        ? {
            providerId: "cloudflare-workers-ai",
            modelId: "@cf/moonshotai/kimi-k2.6",
          }
        : scenario === "long-model"
          ? {
              providerId: "openai",
              modelId: "gpt-6-luna-long-context-preview-2026-10-28",
            }
          : scenario === "conversation-answered-inbox-lag"
            ? { providerId: "openai", modelId: "openai/gpt-6-luna" }
            : { providerId: "camel", modelId: "auto" };

  const prompt =
    scenario === "websites" ||
    scenario === "websites-held" ||
    scenario === "websites-collision"
      ? "Hi, can someone help me choose the right consulting plan?"
      : publishedGame
        ? "Make me a tiny game about a frog"
        : (titles[index] ?? "Grove demo prompt");
  const commandId = `preview-command-${sessionId}`;
  const settled =
    status === "idle" &&
    ![
      "conversation-failed",
      "conversation-restarted",
      "credit-refused",
      "conversation-interrupted",
      "conversation-cancelled",
    ].includes(scenario);
  let snapshot: SessionSnapshot = {
    sessionId,
    toolOutput: [],
    cursor: "preview:1",
    hasMore: false,
    messages:
      scenario === "conversation-empty" || scenario === "starter"
        ? // Only the Team's first conversation opens with the Agent's own line.
          scenario === "starter" && sessionId === "shiitake-new"
          ? [setupOpener]
          : []
        : [
            {
              id: "preview-user",
              sequence: 1,
              commandId,
              value: {
                role: "user",
                content: prompt,
                timestamp: Date.now(),
              },
            },
            ...(settled
              ? [
                  {
                    id: "preview-assistant",
                    sequence: 2,
                    commandId: null,
                    value: {
                      role: "assistant",
                      api: "pi",
                      provider: inheritedModel.providerId,
                      model: inheritedModel.modelId,
                      content: [
                        {
                          type: "text",
                          text: publishedGame
                            ? `I built and checked your frog game.\n\nPublished ${publishedGameFixture.title} @sha256:demo\nShare: ${publishedGameFixture.shareUrl}`
                            : scenario === "websites" ||
                                scenario === "websites-held" ||
                                scenario === "websites-collision"
                              ? "Of course. I'll bring in a teammate to help with your plans and pricing."
                              : `${prompt} Grove demo complete.`,
                        },
                      ],
                      stopReason: "stop",
                      timestamp: Date.now(),
                      usage: {
                        input: catalogReply ? 500 : 1,
                        output: catalogReply ? 186 : 1,
                        cacheRead: 0,
                        cacheWrite: 0,
                        totalTokens: catalogReply ? 686 : 2,
                        cost: {
                          input: catalogReply ? 0.00008 : 0,
                          output: catalogReply ? 0.0001 : 0,
                          cacheRead: 0,
                          cacheWrite: 0,
                          total: catalogReply ? 0.00018 : 0,
                        },
                      },
                    },
                  } satisfies SessionSnapshot["messages"][number],
                ]
              : []),
          ],
    terminals:
      scenario === "conversation-failed" ||
      scenario === "conversation-restarted"
        ? [
            {
              commandId,
              outcome: "failed",
              sequence: 2,
              diagnostic:
                scenario === "conversation-restarted"
                  ? "The Agent restarted mid-task. Ask it to continue."
                  : "The image provider is unavailable.",
            },
          ]
        : scenario === "conversation-interrupted"
          ? [
              {
                commandId,
                outcome: "interrupted",
                sequence: 2,
                diagnostic: "The connection ended before the run finished.",
              },
            ]
          : scenario === "conversation-cancelled"
            ? [
                {
                  commandId,
                  outcome: "cancelled",
                  sequence: 2,
                  diagnostic: null,
                },
              ]
            : settled && scenario !== "conversation-empty"
              ? [
                  {
                    commandId,
                    outcome: "completed",
                    sequence: 2,
                    diagnostic: null,
                  },
                ]
              : [],
    pending: { total: 0, prompts: [], hasMore: false },
    // Mirror the owner: a settled Session has its reply and reads idle; work
    // in play has only its prompt so far.
    activity:
      scenario === "conversation-compacting"
        ? runningActivity({ compaction: { trigger: "threshold" } })
        : scenario === "conversation-model-retry"
          ? runningActivity({
              retry: {
                attempt: 1,
                maxAttempts: 3,
                delayMs: 2_000,
                errorMessage: "The model provider is rate limiting us (429).",
                scheduledAt: Date.now(),
              },
            })
          : status === "idle"
            ? idleActivity
            : status === "queued"
              ? queuedActivity(`preview-queued-${sessionId}`)
              : runningActivity(),
    progress: null,
    attention: [],
    // A test extension advertises `/water`; Grove names no command itself.
    extensions:
      scenario === "subagents" && sessionId === "gardener-1"
        ? { ...gardenSlots(), ...subagentSlots }
        : gardenSlots(),
  };
  if (
    scenario === "websites" ||
    scenario === "websites-held" ||
    scenario === "websites-collision"
  ) {
    const reply = snapshot.messages.find(
      (message) => message.value.role === "assistant",
    )?.value;
    if (reply?.role !== "assistant")
      throw new Error("Website fixture needs a settled reply");
    snapshot = {
      ...snapshot,
      messages: [
        ...snapshot.messages,
        {
          id: "preview-operator",
          sequence: 3,
          commandId: null,
          meta: {
            author: {
              kind: "member",
              id:
                scenario === "websites-collision" ? "user_ada_one" : "user_ada",
              name: "Ada",
            },
          },
          value: {
            ...reply,
            api: "operator",
            provider: "operator",
            model: "",
            content: [
              {
                type: "text",
                text: "Hi, I'm Ada. I can help you choose the right plan.",
              },
            ],
          },
        },
      ],
    };
    if (scenario === "websites-collision") {
      const first = snapshot.messages.at(-1);
      if (!first) throw new Error("Website operator fixture missing");
      snapshot = {
        ...snapshot,
        messages: [
          ...snapshot.messages,
          {
            ...first,
            id: "preview-second-operator",
            sequence: 4,
            meta: {
              author: { kind: "member", id: "user_ada_two", name: "Ada" },
            },
            value: {
              ...reply,
              api: "operator",
              provider: "operator",
              model: "",
              content: [
                {
                  type: "text",
                  text: "Hi, I'm Ada too. I'll help with your timeline.",
                },
              ],
            },
          },
        ],
      };
    }
  }
  if (scenario === "rich-reply" && sessionId === "gardener-1") {
    const reply = snapshot.messages.find(
      (message) => message.value.role === "assistant",
    )?.value;
    if (reply?.role !== "assistant")
      throw new Error("Rich reply fixture needs a settled reply");
    snapshot = {
      ...snapshot,
      messages: [
        ...snapshot.messages.map((message) => {
          if (message.value.role === "user")
            return {
              ...message,
              value: {
                ...message.value,
                content:
                  "Can you send the plan?\nThe notes are at https://example.com/notes",
              },
            };
          if (message.value.role === "assistant")
            return {
              ...message,
              value: {
                ...message.value,
                content: [
                  { type: "thinking" as const, thinking: "Measure the beds." },
                  { type: "text" as const, text: richReply },
                ],
              },
            };
          return message;
        }),
        {
          id: "list-call",
          sequence: 3,
          commandId: null,
          value: {
            ...reply,
            content: [
              {
                type: "toolCall",
                id: "list-beds",
                name: "bash",
                arguments: { command: "ls beds" },
              },
            ],
          },
        },
        {
          id: "list-result",
          sequence: 4,
          commandId: null,
          value: {
            role: "toolResult",
            toolCallId: "list-beds",
            toolName: "bash",
            content: [{ type: "text", text: "north\nsouth\neast" }],
            isError: false,
            timestamp: Date.now(),
          },
        },
      ],
    };
  }
  if (scenario === "timeline" && sessionId === "gardener-1") {
    const settledReply = snapshot.messages.find(
      (message) => message.value.role === "assistant",
    )?.value;
    if (settledReply?.role !== "assistant")
      throw new Error("Timeline fixture needs a settled reply");
    // A current model, not the retired camel/auto the base reply carries.
    const reply = {
      ...settledReply,
      provider: "openai",
      model: "openai/gpt-6-luna",
    };
    const user = (
      id: string,
      sequence: number,
      text: string,
    ): SessionSnapshot["messages"][number] => ({
      id,
      sequence,
      commandId: `command-${id}`,
      value: { role: "user", content: text, timestamp: Date.now() },
    });
    const assistant = (
      id: string,
      sequence: number,
      text: string,
      thinking: string,
    ): SessionSnapshot["messages"][number] => ({
      id,
      sequence,
      commandId: null,
      value: {
        ...reply,
        content: [
          { type: "thinking", thinking },
          { type: "text", text },
        ],
      },
    });
    const messages: SessionSnapshot["messages"] = [
      user(
        "courtyard",
        1,
        "Can you plan a planting layout for the courtyard? It gets morning sun and is shady after 2pm.",
      ),
      assistant(
        "notes",
        2,
        "Let me read the courtyard notes first so the plan fits the beds you have.",
        "Check the existing beds and match the afternoon shade.",
      ),
      {
        id: "read-call",
        sequence: 3,
        commandId: null,
        value: {
          ...reply,
          content: [
            {
              type: "toolCall",
              id: "read-notes",
              name: "read",
              arguments: { path: "notes/courtyard.md" },
            },
          ],
        },
      },
      {
        id: "read-result",
        sequence: 4,
        commandId: null,
        value: {
          role: "toolResult",
          toolCallId: "read-notes",
          toolName: "read",
          content: [
            {
              type: "text",
              text: "Two raised beds, a shaded north wall, and clay soil.",
            },
          ],
          isError: false,
          timestamp: Date.now(),
        },
      },
      {
        id: "layout",
        sequence: 5,
        commandId: null,
        value: {
          ...reply,
          content: [
            {
              type: "text",
              text: "Here is a layout for the two raised beds:\n\n- **North bed (against the wall):** ferns, hostas and astilbe, which like the cool afternoon shade.\n- **South bed:** foxgloves at the back, heuchera and hardy geraniums in front.\n\nClay loam drains slowly, so I would mix in grit before planting.",
            },
          ],
        },
      },
      {
        // Another Agent's message, as the host stamps a delegated reply.
        ...user(
          "soil-report",
          6,
          "Soil test finished: pH 6.8, heavy clay, low in potassium. Add grit and a potash feed before planting.",
        ),
        meta: {
          author: { id: "agent_soil", name: "Soil analyst", kind: "agent" },
        },
      },
      user(
        "flowers",
        7,
        "Nice. Can you add something that flowers in late summer?",
      ),
      assistant(
        "summer",
        8,
        "Add **Japanese anemones** to the south bed: they flower from August to October and are happy in part shade.\n\nToad lilies would suit the north bed too.",
        "Choose late flowers that tolerate shade.",
      ),
    ];
    const terminals: SessionSnapshot["terminals"] = [
      {
        commandId: "command-flowers",
        outcome: "completed",
        sequence: 9,
        diagnostic: null,
      },
    ];
    snapshot = { ...snapshot, messages, terminals };
  }
  if (scenario === "fork" && fork !== undefined && status === "idle") {
    const template = snapshot.messages.find(
      (message) => message.value.role === "assistant",
    )?.value;
    if (template?.role !== "assistant")
      throw new Error("Fork fixture needs a settled reply");
    const turns = [
      ["Plan the fern bed", "The fern bed goes in the shady corner."],
      ["Which compost suits ferns?", "Leaf mould, mixed half and half."],
      ["Add a trellis for the beans", "A bamboo trellis on the sunny wall."],
      ["Write the watering schedule", "Water every second morning."],
    ] as const;
    const messages: SessionSnapshot["messages"] =
      fork.kept ??
      turns.flatMap(([ask, answer], turn) => [
        {
          id: `fork-user-${String(turn + 1)}`,
          sequence: turn * 2 + 1,
          commandId: `fork-command-${String(turn + 1)}`,
          value: { role: "user", content: ask, timestamp: Date.now() },
        },
        {
          id: `fork-reply-${String(turn + 1)}`,
          sequence: turn * 2 + 2,
          commandId: null,
          value: { ...template, content: [{ type: "text", text: answer }] },
        },
      ]);
    // A user message with a later reply is a completed turn; a fork that ends
    // at its anchor message leaves that last turn unanswered.
    const terminals: SessionSnapshot["terminals"] = messages.flatMap(
      (message, at) => {
        const reply = messages[at + 1];
        return message.value.role === "user" &&
          message.commandId !== null &&
          at + 1 < messages.length
          ? [
              {
                commandId: message.commandId,
                outcome: "completed" as const,
                sequence: reply.sequence,
                diagnostic: null,
              },
            ]
          : [];
      },
    );
    snapshot = { ...snapshot, messages, terminals };
  }
  if (
    (scenario === "prints-panel" ||
      scenario === "read-back-image" ||
      scenario === "chat-media") &&
    sessionId === "gardener-1"
  ) {
    const settledReply = snapshot.messages.find(
      (message) => message.value.role === "assistant",
    )?.value;
    if (settledReply?.role !== "assistant")
      throw new Error("Prints panel fixture needs a settled reply");
    const reply = {
      ...settledReply,
      provider: "openai",
      model: "openai/gpt-6-luna",
    };
    const panel = {
      printId: "print_bus_stop_1",
      destination: {
        computerId: "computer-a",
        path: "/prints/mira-bus-stop-in-the-rain.png",
      },
      format: "png",
      width: 1536,
      height: 1024,
      bytes: 4945,
      costMilliunits: 210,
      model: "gpt-image-2",
    };
    const messages: SessionSnapshot["messages"] = [
      {
        id: "panel-ask",
        sequence: 1,
        commandId: "command-panel-ask",
        value: {
          role: "user",
          content: "@Mira at the bus stop in the rain, storybook style",
          timestamp: Date.now(),
        },
      },
      {
        id: "panel-call",
        sequence: 2,
        commandId: null,
        value: {
          ...reply,
          content: [
            {
              type: "toolCall",
              id: "panel-execute",
              name: "execute",
              arguments: {
                code: "return await env.PRINTS.generateImage({ prompt: 'Mira at the bus stop in the rain', characters: ['Mira'], style: 'storybook' })",
              },
            },
          ],
        },
      },
      {
        id: "panel-result",
        sequence: 3,
        commandId: null,
        value: {
          role: "toolResult",
          toolCallId: "panel-execute",
          toolName: "execute",
          content: [
            {
              type: "text",
              // A Hub Agent reads the saved file back itself, because the
              // generation result reaches it later as an approval message.
              text: JSON.stringify(
                scenario === "read-back-image"
                  ? { path: panel.destination.path, bytes: panel.bytes }
                  : panel,
              ),
            },
            { type: "image", data: printsPanelPng, mimeType: "image/png" },
          ],
          isError: false,
          timestamp: Date.now(),
        },
      },
      ...(scenario === "chat-media"
        ? [
            {
              id: "clip-saved",
              sequence: 4,
              commandId: null,
              value: {
                role: "user" as const,
                content: "Your clip is saved.",
                timestamp: Date.now(),
              },
              meta: {
                media: {
                  computerId: panel.destination.computerId,
                  path: "/prints/bus-stop-rain.mp4",
                  format: "mp4",
                  printId: "print_bus_stop_clip",
                },
              },
            },
            {
              // A video Prints does not keep: the row is its name and Download.
              id: "clip-kept",
              sequence: 5,
              commandId: null,
              value: {
                role: "user" as const,
                content: "The second take is on your Computer.",
                timestamp: Date.now(),
              },
              meta: {
                media: {
                  computerId: panel.destination.computerId,
                  path: "/clips/the-second-take-of-the-bus-stop-in-the-rain-with-a-much-longer-name.mp4",
                  format: "mp4",
                },
              },
            },
          ]
        : []),
      {
        id: "panel-reply",
        sequence: 6,
        commandId: null,
        value: {
          ...reply,
          content: [
            {
              type: "text",
              text: "Here is the panel: Mira waiting at the bus stop in the rain, in your storybook style. It is saved in Prints as print_bus_stop_1 and cost 0.21 credits.",
            },
          ],
        },
      },
    ];
    snapshot = {
      ...snapshot,
      messages,
      terminals: [
        {
          commandId: "command-panel-ask",
          outcome: "completed",
          sequence: 7,
          diagnostic: null,
        },
      ],
    };
  }
  if (scenario === "conversation-model-failing") {
    // A failed reply, then the wait before the last try. The wait carries the
    // identity text the owner stores when it has no typed cause.
    snapshot = {
      ...snapshot,
      activity: runningActivity({
        retry: {
          attempt: 3,
          maxAttempts: 3,
          delayMs: 600_000,
          errorMessage:
            "Model request failed. Retry the request. reason_unavailable: run=mule_run_fixture; provider=cloudflare-workers-ai; model=@cf/zai-org/glm-5.3",
          scheduledAt: Date.now(),
        },
      }),
      progress: null,
      messages: [
        ...snapshot.messages,
        ...[2, 3, 4].map((sequence) => ({
          id: `failed-try-${String(sequence)}`,
          sequence,
          commandId: null,
          value: {
            role: "assistant" as const,
            api: "openai-completions",
            provider: "cloudflare-workers-ai",
            model: "@cf/zai-org/glm-5.3",
            content: [],
            stopReason: "error" as const,
            errorMessage:
              "Model request failed (provider_unavailable). Retry the request.",
            modelFailure: {
              provider: "cloudflare-workers-ai",
              cause: { code: "provider_unavailable" as const },
            },
            timestamp: Date.now(),
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: {
                input: 0,
                output: 0,
                cacheRead: 0,
                cacheWrite: 0,
                total: 0,
              },
            },
          },
        })),
      ],
    };
  }
  if (scenario === "credit-refused") {
    // Exactly what the Hub saves when a Team with no credit sends a chat.
    snapshot = {
      ...snapshot,
      activity: idleActivity,
      progress: null,
      messages: [
        ...snapshot.messages,
        {
          id: "credit-refusal",
          sequence: 2,
          commandId,
          value: {
            role: "assistant",
            api: "hub-admission",
            provider: "hub",
            model: "admission",
            content: [
              {
                type: "text",
                text: "Your Team is out of credit.",
              },
            ],
            stopReason: "error",
            errorMessage: "insufficient_balance",
            modelFailure: {
              provider: "hub",
              cause: { code: "insufficient_credit" },
            },
            timestamp: Date.now(),
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: {
                input: 0,
                output: 0,
                cacheRead: 0,
                cacheWrite: 0,
                total: 0,
              },
            },
          },
        },
      ],
      terminals: [
        {
          commandId,
          outcome: "failed",
          sequence: 3,
          diagnostic: "insufficient_balance",
        },
      ],
    };
  }
  if (scenario === "failed-turn-retry") {
    admittedRequests.set("failed-request", commandId);
    snapshot = {
      ...snapshot,
      activity: idleActivity,
      progress: null,
      messages: [
        {
          id: "failed-user",
          requestId: "failed-request",
          commandId,
          sequence: 1,
          value: {
            role: "user",
            content: [
              { type: "text", text: "Retry this attached frame." },
              {
                type: "image",
                mimeType: "image/png",
                data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6KQAAAABJRU5ErkJggg==",
              },
            ],
            timestamp: Date.now(),
          },
        },
      ],
      terminals: [
        {
          commandId,
          outcome: "failed",
          sequence: 2,
          diagnostic: "The worker stopped.",
        },
      ],
    };
  }
  if (scenario === "admission-retry") {
    snapshot = {
      ...snapshot,
      activity: queuedActivity("newer-image-command"),
      progress: null,
      messages: [],
      terminals: [],
      pending: {
        total: 1,
        hasMore: false,
        prompts: [
          {
            commandId: "newer-image-command",
            requestId: "newer-image-request",
            text: "Compare this frame.",
            delivery: "followUp",
            images: [
              {
                type: "image",
                mimeType: "image/png",
                data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6KQAAAABJRU5ErkJggg==",
              },
            ],
          },
        ],
      },
    };
  }
  if (scenario === "queued-recall" || scenario === "queued-cancel") {
    admittedRequests.set("request-A", "recall-A");
    admittedRequests.set("request-B", "recall-B");
    snapshot = {
      ...snapshot,
      activity: queuedActivity("recall-A"),
      progress: null,
      pending: {
        total: 2,
        hasMore: false,
        prompts: [
          {
            commandId: "recall-A",
            requestId: "request-A",
            text:
              scenario === "queued-cancel"
                ? "Cancel this queued task."
                : "A stays queued",
            delivery: "followUp",
          },
          {
            commandId: "recall-B",
            requestId: "request-B",
            text:
              scenario === "queued-cancel"
                ? "Keep this queued task."
                : "B recall target",
            delivery: "followUp",
            images: [
              {
                type: "image",
                data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6KQAAAABJRU5ErkJggg==",
                mimeType: "image/png",
              },
            ],
          },
        ],
      },
    };
    if (scenario === "queued-cancel")
      snapshot = {
        ...snapshot,
        activity: runningActivity(),
        progress: {
          messageId: "queued-cancel-progress",
          revision: 1,
          text: "The current turn keeps running.",
          thinking: "",
          textOffset: 0,
          thinkingOffset: 0,
          textTruncated: false,
          thinkingTruncated: false,
        },
      };
  }
  // Each watcher has its own queue, so two frames of one Grove (a dashboard
  // tile and the full window) can follow the same Session.
  type Watcher = { frames: SessionFrame[]; wake?: () => void; closed: boolean };
  const watchers = new Set<Watcher>();
  const publish = () => {
    for (const watcher of watchers) {
      watcher.frames.push({
        kind: "reset",
        reason: "history_unavailable",
        cursor: snapshot.cursor,
        baseline: snapshot,
      });
      watcher.wake?.();
    }
  };
  // The browser proof intercepts this fixture door and runs real Almanac storage,
  // tools and Session controls in its Node process. No scheduling is simulated here.
  async function almanacRequest(
    input: Readonly<{
      prompt?: PromptCommand;
      command?: string;
      input?: Json;
    }> = {},
  ) {
    const response = await fetch("/__almanac-fixture", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...input, sessionId }),
    });
    if (!response.ok) throw new Error(await response.text());
    const result = Schema.decodeUnknownSync(
      Schema.Struct({
        snapshot: Schema.Json,
        accepted: Schema.NullOr(AcceptedSchema),
      }),
    )(await response.json());
    snapshot = parseSessionSnapshot(JSON.stringify(result.snapshot));
    publish();
    return result;
  }
  function listen() {
    const watcher: Watcher = { frames: [], closed: false };
    watchers.add(watcher);
    async function* changes(): AsyncGenerator<SessionFrame> {
      try {
        while (!watcher.closed) {
          if (watcher.frames.length === 0)
            await new Promise<void>((resolve) => {
              watcher.wake = resolve;
            });
          while (watcher.frames.length > 0) {
            const frame = watcher.frames.shift();
            if (frame) yield frame;
          }
        }
      } finally {
        watchers.delete(watcher);
      }
    }
    return {
      changes: changes(),
      close: () => {
        watcher.closed = true;
        watcher.wake?.();
      },
    };
  }
  let refuseAdmission: ((reason: Error) => void) | undefined;
  let heldAdmission = false;
  const modelsQueue = new Set([
    "queued-recall",
    "failed-turn-retry",
    "admission-retry",
  ]).has(scenario);

  function cancelDelayed(input: CancelCommand): Promise<CancelResult> {
    if (!input.onlyIfPending)
      return Promise.reject(
        new Error("Queued cancellation must be pending-only"),
      );
    return new Promise((resolve) => {
      setTimeout(() => {
        if (
          !snapshot.pending.prompts.some(
            (prompt) => prompt.commandId === input.commandId,
          )
        ) {
          resolve({ status: "too_late", commandId: input.commandId });
          return;
        }
        const prompts = snapshot.pending.prompts.filter(
          (prompt) => prompt.commandId !== input.commandId,
        );
        snapshot = {
          ...snapshot,
          pending: { total: prompts.length, hasMore: false, prompts },
        };
        publish();
        resolve({ status: "accepted", commandId: input.commandId });
      }, 2500);
    });
  }

  function recallQueued(input: CancelCommand): Promise<CancelResult> {
    if (
      !snapshot.pending.prompts.some(
        (prompt) => prompt.commandId === input.commandId,
      )
    )
      return Promise.resolve({
        status: "too_late",
        commandId: input.commandId,
      });
    const prompts = snapshot.pending.prompts.filter(
      (prompt) => prompt.commandId !== input.commandId,
    );
    snapshot = {
      ...snapshot,
      activity:
        prompts.length === 0
          ? idleActivity
          : queuedActivity(prompts[0].commandId),
      pending: { total: prompts.length, hasMore: false, prompts },
    };
    publish();
    if (scenario === "admission-retry") {
      // Refuse the held local request after Recall has restored its newer
      // queued payload. The next event turn follows Recall's microtasks.
      setTimeout(() => {
        refuseAdmission?.(new Error("Prompt admission refused"));
        refuseAdmission = undefined;
      }, 0);
    }
    return Promise.resolve({
      status: "accepted",
      commandId: input.commandId,
    });
  }

  function admitQueued(input: PromptCommand): Promise<Accepted> {
    if (scenario === "admission-retry" && !heldAdmission) {
      heldAdmission = true;
      return new Promise((_resolve, reject) => {
        refuseAdmission = reject;
      });
    }
    if (withdrawnRequests.has(input.requestId))
      return Promise.reject(new Error("Request was withdrawn"));
    const prior = admittedRequests.get(input.requestId);
    if (prior !== undefined)
      return Promise.resolve({ status: "accepted", commandId: prior });
    const commandId = `preview-${input.requestId}`;
    admittedRequests.set(input.requestId, commandId);
    const prompt = {
      commandId,
      requestId: input.requestId,
      text: input.text,
      delivery: input.delivery,
    };
    const prompts = [
      ...snapshot.pending.prompts,
      input.images === undefined ? prompt : { ...prompt, images: input.images },
    ];
    snapshot = {
      ...snapshot,
      activity:
        scenario === "failed-turn-retry" || scenario === "admission-retry"
          ? queuedActivity(commandId)
          : snapshot.activity,
      pending: { total: prompts.length, hasMore: false, prompts },
    };
    publish();
    return Promise.resolve({ status: "accepted", commandId });
  }

  const firstReply = {
    id: "first-reply",
    sequence: 1,
    commandId: null,
    value: {
      role: "assistant",
      api: "pi",
      provider: "camel",
      model: "auto",
      content: [{ type: "text", text: "Hello." }],
      stopReason: "stop",
      timestamp: Date.now(),
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    },
  } satisfies SessionSnapshot["messages"][number];

  /** Hand the running turn to the browser proof, one owner state at a time. */
  function driveTurn(
    commandId: string,
    end: (outcome: "completed" | "failed") => void,
  ): void {
    const running = { queue: { state: "running", commandId } } as const;
    const step = (change: Partial<SessionSnapshot>) => {
      snapshot = { ...snapshot, ...change };
      publish();
    };
    Reflect.set(globalThis, "groveTurn", {
      tool: () => {
        step({
          activity: runningActivity({ ...running, activeTool: "bash" }),
          progress: null,
        });
      },
      stream: (text: string) => {
        step({
          activity: runningActivity(running),
          progress: {
            messageId: `progress-${commandId}`,
            revision: text.length,
            text,
            thinking: "",
            textOffset: 0,
            thinkingOffset: 0,
            textTruncated: false,
            thinkingTruncated: false,
          },
        });
      },
      approval: () => {
        const sequence =
          Math.max(0, ...snapshot.messages.map((entry) => entry.sequence)) + 1;
        // The maintained App-write producer ends the call with approval_pending.
        // The card itself is subsequently read from the member approvals door.
        step({
          activity: idleActivity,
          progress: null,
          messages: [
            ...snapshot.messages,
            {
              ...firstReply,
              id: `approval-call-${commandId}`,
              sequence,
              commandId,
              value: {
                ...firstReply.value,
                content: [
                  { type: "text", text: snapshot.progress?.text ?? "" },
                  {
                    type: "toolCall",
                    id: `approval-tool-${commandId}`,
                    name: "execute",
                    arguments: {
                      code: "// Publication is waiting for approval",
                    },
                  },
                ],
              },
            },
            {
              id: `approval-result-${commandId}`,
              sequence: sequence + 1,
              commandId,
              value: {
                role: "toolResult",
                toolCallId: `approval-tool-${commandId}`,
                toolName: "execute",
                content: [
                  {
                    type: "text",
                    text: "Error: approval_pending: Waiting for your approval.",
                  },
                ],
                isError: true,
                timestamp: Date.now(),
              },
            },
          ],
          terminals: [
            ...snapshot.terminals,
            {
              commandId,
              outcome: "completed",
              sequence: sequence + 2,
              diagnostic: null,
            },
          ],
        });
      },
      finish: () => {
        end("completed");
      },
      fail: () => {
        end("failed");
      },
    });
  }

  function replyInInbox(input: PromptCommand): Promise<Accepted> {
    if (withdrawnRequests.has(input.requestId))
      return Promise.reject(new Error("Request was withdrawn"));
    // The Agent admits one request ID once: a repeat of the same work is the
    // command it made, and a repeat that differs (other text, images or
    // delivery) is refused as a conflict, as Shiitake's `sameAcceptedWork` does.
    const earlier = admittedRequests.get(input.requestId);
    if (earlier !== undefined) {
      const before = admittedWork.get(input.requestId);
      const same =
        before?.text === input.text &&
        before.delivery === input.delivery &&
        JSON.stringify(before.images) === JSON.stringify(input.images);
      return same
        ? Promise.resolve({ status: "accepted", commandId: earlier })
        : Promise.reject(
            new Error(
              "A different prompt was already sent under this request ID",
            ),
          );
    }
    admittedWork.set(input.requestId, {
      text: input.text,
      delivery: input.delivery,
      images: input.images,
    });
    admittedPrompts.push({
      sessionId,
      requestId: input.requestId,
      text: input.text,
    });
    // A new Team's first conversation is empty, so its reply is the plain one.
    const reply =
      snapshot.messages.find(
        (message) =>
          message.value.role === "assistant" && message.id !== setupOpener.id,
      ) ?? firstReply;
    if (reply.value.role !== "assistant")
      throw new Error("Stable inbox fixture needs an assistant reply");
    const workId = `preview-${input.requestId}`;
    admittedRequests.set(input.requestId, workId);
    const sequence =
      Math.max(
        0,
        ...snapshot.messages.map((message) => message.sequence),
        ...snapshot.terminals.map((terminal) => terminal.sequence),
      ) + 1;
    snapshot = {
      ...snapshot,
      activity: runningActivity({
        queue: { state: "running", commandId: workId },
      }),
      messages: [
        ...snapshot.messages,
        {
          id: `user-${workId}`,
          sequence,
          commandId: workId,
          requestId: input.requestId,
          // A prompt whose author's name is the member's user id. A solo chat
          // must never show it.
          meta: authorMeta({
            kind: "member",
            id: staleAuthorId,
            name: staleAuthorId,
          }),
          value: { role: "user", content: input.text, timestamp: Date.now() },
        },
      ],
    };
    onTurn?.("running", Date.now());
    publish();
    const end = (outcome: "completed" | "failed") => {
      snapshot = {
        ...snapshot,
        cursor: `preview:${String(sequence + 2)}`,
        activity: idleActivity,
        progress: null,
        terminals: [
          ...snapshot.terminals,
          {
            commandId: workId,
            outcome,
            sequence: sequence + 2,
            diagnostic:
              outcome === "failed"
                ? "The model provider is unavailable."
                : null,
          },
        ],
        messages: [
          ...snapshot.messages,
          {
            ...reply,
            id: `reply-${workId}`,
            sequence: sequence + 1,
            commandId: workId,
            value: {
              ...reply.value,
              content: [
                { type: "text", text: `Local reply ${String(sequence)}.` },
              ],
              timestamp: Date.now(),
            },
          },
        ],
      };
      onTurn?.("done", Date.now());
      publish();
    };
    if (scenario === "controlled-turns") driveTurn(workId, end);
    else
      setTimeout(() => {
        end("completed");
      }, 650);
    return Promise.resolve({ status: "accepted", commandId: workId });
  }

  function forkAt(input: ForkCommand): Promise<ForkedSession> {
    const at = snapshot.messages.findIndex(
      (message) => message.id === input.entryId,
    );
    if (fork === undefined || at === -1)
      return Promise.reject(new Error("Fork message is unavailable"));
    return Promise.resolve({
      sessionId: fork.create(snapshot.messages.slice(0, at + 1)),
    });
  }

  const phases =
    scenario === "send-phases" && sessionId === "gardener-1"
      ? sendPhases(snapshot, onTurn)
      : undefined;
  function command(input: AdmissionCommand): Promise<Accepted>;
  function command(
    input: CancelCommand | SendNowCommand,
  ): Promise<CancelResult>;
  function command(input: UnrecordedCommand): Promise<undefined>;
  function command(input: ForkCommand): Promise<ForkedSession>;
  function command(input: SessionCommand): Promise<PreviewResult>;
  function command(input: SessionCommand): Promise<PreviewResult> {
    if (phases !== undefined) {
      // The proof counts what the person's keys sent.
      (globalThis.groveSentCommands ??= []).push(input.type);
      if (input.type === "prompt") return phases.admit(input);
      if (input.type === "cancel") return phases.cancel(input.commandId);
      if (input.type === "send_now")
        return Promise.resolve({
          status: "accepted",
          commandId: input.commandId,
        });
    }
    if (input.type === "cancel") {
      if (scenario === "queued-cancel") return cancelDelayed(input);
      if (modelsQueue) return recallQueued(input);
    }
    if (input.type === "fork" && scenario === "fork") return forkAt(input);
    if (input.type === "prompt") {
      if (scenario === "almanac")
        return almanacRequest({ prompt: input }).then(({ accepted }) => {
          if (accepted === null)
            throw new Error("Schedule prompt was not admitted");
          return accepted;
        });
      if (modelsQueue) return admitQueued(input);
      if (
        scenario === "stable-inbox" ||
        scenario === "two-frames" ||
        scenario === "starter" ||
        scenario === "conversation-empty" ||
        scenario === "controlled-turns"
      )
        return replyInInbox(input);
    }
    return previewCommand(input);
  }
  return {
    address: `grove-preview:${sessionId}`,
    readSettlement: unsupported,
    latestPending: () =>
      Promise.resolve(snapshot.pending.prompts.at(-1) ?? null),
    command,
    withdraw: (requestId) => {
      const commandId = admittedRequests.get(requestId);
      if (commandId !== undefined)
        return Promise.resolve({ status: "accepted", commandId });
      withdrawnRequests.add(requestId);
      return Promise.resolve({ status: "unknown" });
    },
    extension: (id) => ({
      call:
        scenario === "subagents" && id === subagentsContract.id
          ? async (command) => {
              if (command !== "agents") return unsupported();
              const slot = snapshot.extensions[id];
              if (slot.status !== "running") return unsupported();
              const value = Schema.decodeUnknownSync(SubagentsProjection)(
                slot.value,
              );
              snapshot = {
                ...snapshot,
                extensions: {
                  ...snapshot.extensions,
                  [id]: {
                    ...slot,
                    value: Schema.encodeSync(SubagentsProjection)({
                      ...value,
                      expanded: !value.expanded,
                    }),
                  },
                },
              };
              publish();
              return { type: "done" };
            }
          : scenario === "almanac" && id === almanacContract.id
            ? async (command, input) => {
                await almanacRequest({ command, input });
                return { type: "done" };
              }
            : id === gardenExtensionId
              ? async (command, input) => {
                  const attempt = ++gardenCalls;
                  if (scenario === "command-retry" && attempt >= 2) {
                    // Both attempts stay in flight long enough to inspect the
                    // ordinary running row, not just the failure or final result.
                    await new Promise<void>((resolve) => {
                      setTimeout(resolve, 1250);
                    });
                    if (attempt === 2)
                      throw new Error("The watering service is unavailable.");
                  }
                  return gardenCall(command, input);
                }
              : unsupported,
    }),
    send: unsupported,
    cancel: unsupported,
    abort: unsupported,
    modelPreference: {
      read: (input) =>
        Promise.resolve(
          input?.effective === true
            ? (chosenModel ?? inheritedModel)
            : chosenModel,
        ),
      set: (next) => {
        if (scenario !== "model-picker") return unsupported();
        chosenModel = next;
        return Promise.resolve();
      },
    },
    read: async () => {
      if (phases !== undefined) return phases.read();
      if (scenario === "almanac") await almanacRequest();
      return snapshot;
    },
    subscribe: () => phases?.subscribe() ?? listen().changes,
    watch: async () => {
      if (phases !== undefined) return phases.watch();
      if (scenario === "almanac") await almanacRequest();
      const watcher = listen();
      return {
        snapshot,
        changes: watcher.changes,
        close: () => {
          watcher.close();
          return Promise.resolve();
        },
      };
    },
  };
}

/** Only the existing directory/transport seam is substituted. All inbox UI is production. */
/** Every prompt the preview Agent admitted, once per request ID, for proofs that count them. */
export const admittedPrompts: {
  sessionId: string;
  requestId: string;
  text: string;
}[] = [];

export function createGroveFixture(
  scenario: GroveScenario,
  openRequest: AppOpenRequest | null = null,
  unavailableSessionIds: readonly string[] = [],
  models?: SetupState,
  openBilling: () => Promise<void> = () => Promise.resolve(),
  /** Whether Model keys in this host connects a model, as a real key does. */
  keyConnects = false,
  /** The Team's first Computer waits behind this many starts, itself included. */
  computerQueue?: number,
  /** The Team's setup is still to do, so its first conversation is the setup. */
  setupPending = false,
) {
  const initialVisibility = (): "hidden" | "visible" => "visible";
  const appContext = store({
    computerId: scenario === "chat-media" ? "computer-a" : null,
    focus: { editing: false, surface: null },
    openRequest,
    visibility: initialVisibility(),
    // A host that publishes setup says whether a model is connected.
    ...(models !== undefined && {
      setup: {
        models,
        media: models,
        git: "unknown" as const,
        terminal: "unknown" as const,
        ...(setupPending && { completion: "pending" as const }),
        ...(computerQueue !== undefined && {
          computer: { state: "queued" as const, position: computerQueue },
        }),
      },
    }),
  });
  // The owner's run status drives the shelves; row-states adds a queued row.
  const previewStatus = (agentId: string, index: number): PreviewStatus =>
    scenario === "conversation-queued"
      ? "queued"
      : scenario === "conversation-empty" ||
          scenario === "controlled-turns" ||
          scenario === "two-frames" ||
          scenario === "conversation-answered-inbox-lag" ||
          scenario === "conversation-failed" ||
          scenario === "conversation-restarted" ||
          scenario === "credit-refused" ||
          scenario === "failed-turn-retry" ||
          scenario === "conversation-interrupted" ||
          scenario === "conversation-cancelled"
        ? "idle"
        : agentId === "gardener" && index === 0
          ? "thinking"
          : scenario === "row-states" && agentId === "gardener" && index === 1
            ? "queued"
            : "idle";
  const capabilities = createCapabilityRegistry();
  // The host grants Grove its declared App storage for drafts and setup claims.
  // Frames made from one fixture share the same member-scoped storage owner.
  const storage = createFixtureMemberStorage();
  capabilities.provide(appStorage, storage);
  if (scenario === "chat-media")
    capabilities.provide(computerReadFile, {
      open: ({ path }) =>
        Promise.resolve({
          response: () =>
            Promise.resolve(
              new Response(
                path.endsWith(".mp4")
                  ? Uint8Array.from(originalVideoBytes)
                  : Uint8Array.from(atob(originalPicturePng), (c) =>
                      c.charCodeAt(0),
                    ),
              ),
            ),
          close: () => Promise.resolve(),
          [Symbol.dispose]: () => undefined,
        }),
    });
  if (scenario === "prints-panel" || scenario === "chat-media")
    // The workbench has no media-role App; Open in Prints just resolves.
    capabilities.provide(appsOpen, {
      open: () => Promise.resolve(),
      role: () => Promise.resolve({ displayName: "Prints" }),
    });
  if (
    scenario === "websites" ||
    scenario === "websites-held" ||
    scenario === "websites-collision"
  ) {
    let conversation: AppWebsiteConversation = {
      sessionId: "gardener-1",
      label: "A visitor needs help choosing a plan",
      lastEventAt: 1791453600000,
      needsYou: { at: 1791453600000, reason: "Please reply as a person" },
      held: scenario === "websites-held",
      heldByYou: false,
      heldByName: scenario === "websites-held" ? "Ada" : null,
      holdVersion: scenario === "websites-held" ? 1 : 0,
    };
    const select = (input: { bindingId: string; sessionId: string }) => {
      if (
        input.bindingId !== "website-consulting" ||
        input.sessionId !== conversation.sessionId
      )
        throw new Error("Website conversation not found");
    };
    capabilities.provide(channelsRead, {
      list: () =>
        Promise.resolve({
          websites: [
            {
              bindingId: "website-consulting",
              agentId: "gardener",
              origins: ["https://jamstack.consulting"],
              lifecycle: "active",
            },
          ],
        }),
      conversations: ({ bindingId }) =>
        Promise.resolve({
          conversations:
            bindingId === "website-consulting" ? [conversation] : [],
        }),
    });
    capabilities.provide(channelsPersonalManage, {
      hold: (input) => {
        select(input);
        if (input.expectedVersion !== conversation.holdVersion)
          throw new Error("Conversation changed");
        if (conversation.held && !conversation.heldByYou && !input.confirm)
          throw new Error("Confirmation required");
        conversation = {
          ...conversation,
          held: true,
          heldByYou: true,
          heldByName: "Sam",
          holdVersion: conversation.holdVersion + 1,
        };
        return Promise.resolve(conversation);
      },
      release: (input) => {
        select(input);
        if (input.expectedVersion !== conversation.holdVersion)
          throw new Error("Conversation changed");
        if (!conversation.heldByYou && !input.confirm)
          throw new Error("Not the holder");
        conversation = {
          ...conversation,
          held: false,
          heldByYou: false,
          heldByName: null,
          needsYou: null,
          holdVersion: conversation.holdVersion + 1,
        };
        return Promise.resolve(conversation);
      },
      dismiss: (input) => {
        select(input);
        if (input.expectedVersion !== conversation.holdVersion)
          throw new Error("Conversation changed");
        if (conversation.held || conversation.needsYou === null)
          throw new Error("No request to dismiss");
        conversation = {
          ...conversation,
          needsYou: null,
          holdVersion: conversation.holdVersion + 1,
        };
        return Promise.resolve(conversation);
      },
      reply: (input) => {
        select(input);
        if (!conversation.heldByYou)
          throw new Error("Use Take over to reply to this visitor");
        return Promise.resolve({ status: "sent" });
      },
    });
  }
  const homeSwitch = [
    "home-switch",
    "home-upgrade-failed",
    "home-upgrade-pending",
  ].includes(scenario);
  let repairPending = scenario === "home-upgrade-pending";
  let repairWake: ReturnType<typeof setTimeout> | undefined;
  const homes = new Map<string, string>([
    ["gardener", "Studio"],
    ["librarian", "Studio"],
  ]);
  const connection: AppRoot = {
    notices: createNoticeCenter(),
    capabilities,
    commands: createPreviewCommands(),
    context: appContext,
    identity: { appId: "grove", releaseId: "preview", surfaceId: "main" },
    lifecycle: store("connected"),
    theme: workbenchTheme(),
    ui: {
      openNavigation: unsupported,
      reportStatus: () => Promise.resolve(),
      onStatusAction: () => () => undefined,
      requestAppPermissions: () => Promise.resolve("declined" as const),
      openTeamBilling: openBilling,
      // This story is an eligible payer; no App Billing read grant or balance.
      creditNoticeFacts: () =>
        Promise.resolve({ canAddCredit: scenario === "credit-refused" }),
      requestComputerChoice: () => Promise.reject(new Error("No picker")),
      requestBrowserAction: (action) => {
        if (scenario !== "chat-media" || action.kind !== "saveFile")
          throw new Error("Unexpected browser action");
        // Stands in for the host, which saves an App's file the same way.
        const url = URL.createObjectURL(
          new Blob([Uint8Array.from(action.bytes)], { type: action.mime }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = action.name;
        link.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 0);
        return Promise.resolve({ kind: "saved" as const });
      },
      openSetup: (need) => {
        if (!keyConnects || need !== "model")
          return Promise.resolve("unavailable" as const);
        // Settings closing with a key: the host republishes its setup facts.
        const current = appContext.get();
        appContext.update({
          ...current,
          ...(current.setup !== undefined && {
            setup: { ...current.setup, models: "ready" as const },
          }),
        });
        return Promise.resolve("opened" as const);
      },
      openDesktopSettings: () => Promise.resolve(),
      reportAgentSessionSelection: () => Promise.resolve(),
      notify: () => Promise.resolve(),
      clearNotice: () => Promise.resolve(),
      onNoticeAction: () => () => undefined,
    },
    window: {
      navigation: inertHostNavigation,
      onRecoverUnsavedText: () => () => undefined,
      onBeforeClose: () => () => {
        /* No external window resources. */
      },
    },
    dispose: () => {
      /* All fixture state is local to its story. */
    },
  };
  const sessionOperations = [
    "agent.read",
    "agent.send",
    "agent.manage",
  ] as const;
  // Each Agent wears its own avatar: two chosen looks and one seeded default.
  const agents: AppAgent[] = [
    {
      agentId: "gardener",
      name: "Gardener",
      avatar: {
        v: 1,
        character: "cat",
        appearance: { body: "#9bd47a", stripes: "#e6f8d8" },
        expression: "normal",
        renderStyle: "plain",
      },
      hosting: "hosted" as const,
      sessionOperations,
    },
    {
      agentId: "librarian",
      name: "Librarian",
      avatar: {
        v: 1,
        character: "burger",
        appearance: { topBun: "#9b8cf0", bottomBun: "#ebe6ff" },
        expression: "normal",
        renderStyle: "plain",
      },
      hosting: "hosted" as const,
      sessionOperations,
    },
    {
      agentId: "maker",
      name: "Maker",
      avatar: seededAvatar("maker"),
      hosting: "hosted" as const,
      sessionOperations,
    },
  ];
  // A new Team's first Agent: the Hub starter, in the mushroom's own look.
  if (scenario === "starter")
    agents.splice(0, agents.length, {
      agentId: "shiitake",
      name: "Shiitake",
      avatar: starterAgentAvatar,
      hosting: "hosted" as const,
      sessionOperations,
    });
  const now = Date.now();
  let directoryFailed = false;
  const rowsFor = (agentId: string): MemberInboxSession[] => {
    const rowTitles =
      scenario === "thousand"
        ? Array.from(
            { length: agentId === "gardener" ? 334 : 333 },
            (_, index) => `Conversation ${String(index + 1)}`,
          )
        : titles;
    const rows: MemberInboxSession[] = rowTitles.map((title, index) => {
      const lastActivityAt =
        now -
        (index + agents.findIndex((agent) => agent.agentId === agentId) * 2) *
          600_000;
      const base = {
        agentId,
        sessionId: `${agentId}-${String(index)}`,
        title:
          scenario === "published-game" && agentId === "gardener" && index === 1
            ? "Make me a tiny game about a frog"
            : title,
        createdAt: now - 86_400_000,
        lastActivityAt,
      };
      if (scenario === "conversation-empty")
        return { ...base, state: "done" as const };
      // The Session watch can settle before the next bulk inbox poll.
      if (
        scenario === "conversation-answered-inbox-lag" &&
        base.sessionId === "gardener-1"
      )
        return { ...base, state: "running" as const };
      const listScenario = listStates.get(scenario);
      if (listScenario !== undefined) {
        const listed = listScenario.get(base.sessionId);
        if (listed === "running" || listed === "needs_you")
          return { ...base, state: listed };
        const settled = {
          ...base,
          settledAt: lastActivityAt,
          state:
            listed === "errored" ? ("errored" as const) : ("done" as const),
        };
        // Rows outside the scenario's list were visited after they settled.
        if (listed === undefined)
          return { ...settled, visitedAt: lastActivityAt + 1 };
        return settled;
      }
      if (previewStatus(agentId, index) !== "idle")
        return { ...base, state: "running" as const };
      // Settled rows carry their owner settlement; row-states adds one failed
      // run that has not been seen yet.
      const errored =
        (scenario === "row-states" && agentId === "librarian" && index === 0) ||
        scenario === "conversation-failed" ||
        scenario === "conversation-restarted" ||
        scenario === "credit-refused" ||
        scenario === "failed-turn-retry" ||
        scenario === "conversation-interrupted";
      return {
        ...base,
        settledAt: lastActivityAt,
        state: errored ? ("errored" as const) : ("done" as const),
      };
    });
    if (
      (scenario === "row-states" || scenario === "many-waiting") &&
      agentId === "maker"
    )
      rows.push({ agentId, sessionId: "maker-damaged", state: "unavailable" });
    return rows;
  };
  const noAgents =
    scenario === "no-agents" ||
    scenario === "unfunded" ||
    scenario === "no-agent-access" ||
    scenario === "safety-notice" ||
    scenario === "seller-closed";
  const memberInbox = createFixtureMemberInbox(
    scenario === "empty" ||
      scenario === "starter" ||
      scenario === "start-failed" ||
      noAgents
      ? []
      : agents.flatMap((agent) => rowsFor(agent.agentId)),
    { failFirstRead: scenario === "inbox-retry" },
  );
  if (scenario === "live") {
    // The owner pushes: a settled row starts running, then fails.
    const moved = memberInbox.current("maker", "maker-5");
    if (moved !== undefined && moved.state !== "unavailable") {
      setTimeout(() => {
        memberInbox.push([
          { ...moved, state: "running", lastActivityAt: Date.now() },
        ]);
      }, 1_200);
      setTimeout(() => {
        const at = Date.now();
        memberInbox.push([
          { ...moved, state: "errored", lastActivityAt: at, settledAt: at },
        ]);
      }, 2_400);
    }
  }
  const createdAgents: AppAgent[] = [];
  const archivedAgents = new Set<string>();
  const listAgents = (archived: boolean) =>
    (noAgents ? createdAgents : [...agents, ...createdAgents])
      .filter(({ agentId }) => archivedAgents.has(agentId) === archived)
      .map((agent) => ({ ...agent, mayArchive: true }));
  if (scenario === "model-picker" || scenario === "runtime-thinking")
    capabilities.provide(agentSessionRead, {
      open: () =>
        Promise.resolve({
          fetch: (request: Request) => {
            if (new URL(request.url).pathname !== "/models")
              throw new Error("Unexpected Agent read");
            if (scenario === "runtime-thinking")
              return Promise.resolve(
                Response.json([
                  {
                    providerId: "cloudflare-workers-ai",
                    providerName: "Workers AI",
                    id: "@cf/moonshotai/kimi-k2.6",
                    name: "Kimi K2.6",
                    reasoning: ["high"],
                  },
                ]),
              );
            return Promise.resolve(
              Response.json(
                // The Hub's own list, with the prices the Team pays.
                (
                  [
                    ["openai/gpt-6-luna", "GPT-6 Luna", 0.115, 0.575],
                    ["openai/gpt-6-sol", "GPT-6 Sol", 2.3, 11.5],
                    ["openai/gpt-6.2-sol", "GPT-6.2 Sol", 2.3, 11.5],
                    ["openai/gpt-6.1-terra", "GPT-6.1 Terra", 1.2, 6],
                    ["openai/gpt-6.3-astra", "GPT-6.3 Astra", 9.2, 46],
                    ["openai/gpt-6.2-astra", "GPT-6.2 Astra", 9.2, 46],
                    ["moonshotai/kimi-k3", "Kimi K3", 3.45, 17.25, "open"],
                    [
                      "workers-ai/@cf/deepseek-ai/deepseek-v4.1-flash-1214",
                      "DeepSeek V4.1 Flash",
                      0.345,
                      1.38,
                      "recommended",
                    ],
                    [
                      "moonshotai/kimi-k3.1-pro",
                      "Kimi K3.1 Pro",
                      2.3,
                      11.5,
                      "open",
                    ],
                    [
                      "workers-ai/@cf/zai-org/glm-5.3",
                      "GLM-5.3",
                      1.61,
                      5.06,
                      "open",
                    ],
                    [
                      "workers-ai/@cf/qwen/qwen3.8-27b",
                      "Qwen3.8 27B",
                      0.5175,
                      3.68,
                      "open",
                    ],
                    [
                      "workers-ai/@cf/google/gemma-4-26b-a4b-it",
                      "Gemma 4 26B",
                      0.115,
                      0.345,
                      "open",
                    ],
                    [
                      "workers-ai/@cf/openai/gpt-oss-120b",
                      "gpt-oss-120b",
                      0.4025,
                      0.8625,
                      "open",
                    ],
                  ] as const
                ).map(([id, name, input, output, open]) => ({
                  providerId: "@fungi",
                  providerName: "Fungi",
                  id,
                  upstream: id,
                  name,
                  reasoning: ["low", "high"],
                  cost: { input, output },
                  ...(open && { open: true }),
                  ...(open === "recommended" && { recommended: true }),
                })),
              ),
            );
          },
          close: () => Promise.resolve(),
          [Symbol.dispose]: () => undefined,
        }),
      openInbox: () => capabilities.require(agentSessionWrite).openInbox(),
    });
  capabilities.provide(agentList, {
    list: async () => {
      // The Loading story holds the read open so a proof can look at the loading
      // state as long as it needs; a timed delay raced a loaded browser's first
      // paint. Grove's own read deadline ends the wait.
      if (scenario === "loading") await new Promise<never>(() => undefined);
      if (scenario === "unavailable" && !directoryFailed) {
        directoryFailed = true;
        throw new Error("Agent directory unavailable");
      }
      return listAgents(false);
    },
    archived: () => Promise.resolve(listAgents(true)),
  });
  if (scenario !== "no-agent-access")
    capabilities.provide(agentManage, {
      archive: ({ agentId }) => {
        if (scenario === "archive-app-refused")
          return Promise.resolve({ refused: "app_not_approved" });
        if (scenario === "archive-unreadable")
          return Promise.resolve({ refused: "unreadable" });
        archivedAgents.add(agentId);
        return Promise.resolve({ settled: true });
      },
      restore: ({ agentId }) => {
        archivedAgents.delete(agentId);
        return Promise.resolve({ settled: true });
      },
      open: unsupported,
      attachComputer: ({ computerId }) =>
        computerId === "computer_unavailable"
          ? Promise.reject(
              new AppError("That Computer is no longer available", {
                code: "COMPUTER_REFUSED",
                reason: "computer_refused",
                detail: "That Computer is no longer available",
                retryable: true,
              }),
            )
          : Promise.resolve({
              computerId,
              name:
                computerId === "computer_studio" ? "Studio" : "Travel laptop",
              createdAt: 1,
            }),
      // Two Team Computers, so New Agent shows the picker on the newest.
      computers: async () => {
        const gate = globalThis.groveSlowComputers;
        if (gate)
          await new Promise<void>((release) => {
            gate.release = release;
          });
        return [
          ...(homeSwitch
            ? [
                {
                  computerId: "computer_unavailable",
                  name: "Unavailable Computer",
                  createdAt: 0,
                },
              ]
            : []),
          { computerId: "computer_studio", name: "Studio", createdAt: 1 },
          {
            computerId: "computer_travel",
            name: "Travel laptop",
            createdAt: 2,
          },
        ];
      },
      create: ({ name, avatar }) => {
        if (scenario === "unfunded")
          return Promise.reject(
            new AppError(
              "Add credit to this Team in Billing to create Agents and Computers.",
              { code: "INSUFFICIENT_CREDIT", retryable: false },
            ),
          );
        const agent = {
          agentId: `created-${String(createdAgents.length + 1)}`,
          name,
          avatar:
            avatar ??
            seededAvatar(`created-${String(createdAgents.length + 1)}`),
          hosting: "hosted" as const,
          sessionOperations,
        };
        createdAgents.push(agent);
        return Promise.resolve(agent);
      },
    });
  if (scenario !== "no-agent-access")
    capabilities.provide(agentRename, {
      rename: ({ agentId, name }) => {
        for (const list of [agents, createdAgents]) {
          const index = list.findIndex((agent) => agent.agentId === agentId);
          if (index === -1) continue;
          const updated = { ...list[index], name };
          list[index] = updated;
          return Promise.resolve(updated);
        }
        return Promise.reject(new Error("No such Agent"));
      },
    });
  if (scenario !== "no-agent-access")
    capabilities.provide(agentAvatar, {
      setAvatar: ({ agentId, avatar }) => {
        for (const list of [agents, createdAgents]) {
          const index = list.findIndex((agent) => agent.agentId === agentId);
          if (index === -1) continue;
          const updated = { ...list[index], avatar };
          list[index] = updated;
          return Promise.resolve(updated);
        }
        return Promise.reject(new Error("No such Agent"));
      },
    });
  if (scenario !== "no-agent-access")
    // Stop all answers as the Hub does: two helpers stopped before the Agent
    // that made them, and one helper whose stop is unconfirmed.
    capabilities.provide(agentStop, {
      stopAll: ({ agentId }) => {
        const name =
          agents.find((agent) => agent.agentId === agentId)?.name ?? agentId;
        return Promise.resolve({
          rootAgentId: agentId,
          agents: [
            { agentId: "stop-scout", name: "Scout", outcome: "stopped" },
            { agentId: "stop-maker", name: "Maker", outcome: "stopped" },
            {
              agentId: "stop-archivist",
              name: "Archivist",
              outcome: "failed",
              reason: "it didn't answer within 5 seconds",
            },
            { agentId, name, outcome: "stopped" },
          ],
          schedules: [],
          discoveryFailures: [],
          notPermitted: 0,
        });
      },
    });
  if (scenario !== "no-agent-access") {
    // Gardener has a saved file; librarian has a Home and no file yet, then writes
    // one before the owner's first save; maker has no Home.
    const files = new Map<string, string | null>([
      ["gardener", "Answer in plain language. Keep replies short."],
      ["librarian", null],
    ]);
    const limit = 32_000;
    const view = (agentId: string) => {
      if (agentId === "maker" && repairPending && repairWake === undefined)
        repairWake = setTimeout(() => {
          repairPending = false;
        }, 100);
      const selectedHome = homes.get(agentId);
      const home = homeSwitch
        ? selectedHome === undefined
          ? null
          : { name: selectedHome }
        : agentId === "maker"
          ? null
          : { name: "garden" };
      const content = home === null ? null : (files.get(agentId) ?? null);
      const file = {
        agentId,
        home,
        content,
        bytes: content === null ? 0 : new TextEncoder().encode(content).length,
        limit,
      };
      if (
        (scenario === "home-upgrade-failed" ||
          scenario === "home-upgrade-pending") &&
        agentId === "maker" &&
        home === null
      )
        return {
          ...file,
          homeRepair: repairPending
            ? { computerId: "computer_studio", state: "pending" as const }
            : {
                computerId: "computer_studio",
                state: "failed" as const,
                reason:
                  "The configured Computer is not available on this Oyster",
                at: 1,
              },
        };
      return file;
    };
    // Installed Apps that add to an Agent's runs. Orchard stops being one while
    // the owner reads the list, so attaching it is refused with its cause.
    const extensionNames = new Map([
      ["notes", "Notes"],
      ["garden-journal", "Garden journal"],
      ["shed-planner", "Shed planner"],
      ["orchard", "Orchard keeper"],
    ]);
    const attached = new Map<string, Set<string>>([
      ["gardener", new Set(["notes"])],
    ]);
    const extensionsOf = (agentId: string) => {
      const have = attached.get(agentId) ?? new Set<string>();
      const named = (id: string) => ({
        installationId: id,
        name: extensionNames.get(id) ?? id,
      });
      return {
        agentId,
        attached: [...have].map(named),
        available: [...extensionNames.keys()]
          .filter((id) => !have.has(id))
          .map(named),
      };
    };
    capabilities.provide(agentExtensions, {
      list: ({ agentId }) => Promise.resolve(extensionsOf(agentId)),
      attach: ({ agentId, installationId }) => {
        if (installationId === "orchard")
          return Promise.resolve({ error: "not_extension" as const });
        const have = attached.get(agentId) ?? new Set<string>();
        have.add(installationId);
        attached.set(agentId, have);
        return Promise.resolve(extensionsOf(agentId));
      },
      detach: ({ agentId, installationId }) => {
        attached.get(agentId)?.delete(installationId);
        return Promise.resolve(extensionsOf(agentId));
      },
    });
    // Gardener already runs with Full access; only the owner may change it.
    const fullAccess = new Set<string>(["gardener"]);
    capabilities.provide(approvals, {
      list: () => Promise.resolve({ items: [], nextCursor: null }),
      get: () => Promise.resolve(null),
      answer: () => Promise.resolve({ kind: "refused", reason: "not-found" }),
      setAutoApprove: () =>
        Promise.resolve({ kind: "refused", reason: "not-eligible" }),
      getFullAccess: ({ agentId }) =>
        Promise.resolve({
          agentId,
          enabled: fullAccess.has(agentId),
          exceptions:
            agentId === "gardener"
              ? [
                  {
                    module: "Garden journal",
                    access: "write" as const,
                    enabled: false,
                    scope: "agent" as const,
                  },
                ]
              : [],
          canSet: true,
        }),
      setFullAccess: ({ agentId, enabled }) => {
        if (enabled) fullAccess.add(agentId);
        else fullAccess.delete(agentId);
        return Promise.resolve({
          kind: "updated" as const,
          state: { agentId, enabled, exceptions: [], canSet: true },
        });
      },
    });
    let librarianSaves = 0;
    // One read is asked four times before the person hears why it failed.
    let refusals =
      scenario === "instructions-refused"
        ? 4
        : scenario === "instructions-starting"
          ? 3
          : 0;
    capabilities.provide(agentInstructions, {
      read: ({ agentId }) => {
        if (agentId === "gardener" && refusals > 0) {
          refusals -= 1;
          return Promise.reject(
            appFailureToError(
              homeInstructionsFailure(
                "read",
                scenario === "instructions-refused"
                  ? "capacity"
                  : "starting_timeout",
              ),
            ),
          );
        }
        if (agentId === "gardener" && scenario === "instructions-starting")
          return new Promise((resolve) => {
            // The host holds this read until the Computer is up.
            setTimeout(() => {
              resolve(view(agentId));
            }, 3_000);
          });
        return Promise.resolve(view(agentId));
      },
      set: ({ agentId, expectedContent, content }) => {
        if (view(agentId).home === null)
          return Promise.reject(
            new AppError("This Agent has no Home.", {
              code: "CONFLICT",
              retryable: false,
            }),
          );
        // Librarian writes its own file between the owner's read and first save.
        if (agentId === "librarian" && (librarianSaves += 1) === 1)
          files.set("librarian", "Shelve returns daily. Cite the catalog.");
        if ((files.get(agentId) ?? null) !== expectedContent)
          return Promise.reject(
            new AppError("This file changed. Reload it and try again.", {
              code: "CONFLICT",
              retryable: false,
            }),
          );
        files.set(agentId, content);
        return Promise.resolve(view(agentId));
      },
    });
  }
  capabilities.provide(agentSessionWrite, {
    open: unsupported,
    openInbox: () =>
      Promise.resolve({
        fetch: (request: Request) => {
          if (
            (scenario === "safety-notice" || scenario === "seller-closed") &&
            new URL(request.url).pathname.endsWith("/inbox/notices")
          ) {
            const notice = {
              dispositionId: "app_erasure_workbench",
              appId: "app_notes",
              displayName: "Notes",
              releaseIds: ["rel_notes"],
              createdAt: 1791453600000,
            };
            const sellerClosed = {
              ...notice,
              kind: "seller-closed",
              dispositionId: JSON.stringify([
                "seller-closed",
                "team_studio",
                "team_workbench",
                "app_notes",
              ]),
              sellerAccountId: "team_studio",
              buyerAccountId: "team_workbench",
              sellerName: "Orchard studio",
              requestId: "close-studio",
            };
            return Promise.resolve(
              Response.json({
                items: [scenario === "seller-closed" ? sellerClosed : notice],
                next: null,
              }),
            );
          }
          return memberInbox.transport.fetch(request);
        },
        close: () => Promise.resolve(),
        [Symbol.dispose]: () => undefined,
      }),
  });
  let failedStart = false;
  let previewTurns = 0;
  const forkedTranscripts = new Map<string, SessionSnapshot["messages"]>();
  // Two frames of one Grove open the same Session: both see one transcript.
  const sharedSessions = new Map<string, Session>();
  const startedSessions = new Map<string, string>();
  const startedAt = new Map<string, number>();
  const services = {
    // The real app opens a first conversation by itself; the workbench does too.
    autoOpen: true,
    openAgent: (_capabilities, { agentId }) => {
      if (scenario === "runtime-thinking")
        return Promise.resolve({
          baseUrl: "http://127.0.0.1:61945",
          fetch: globalThis.fetch,
          close: () => Promise.resolve(),
        });
      if (scenario === "open-error" && agentId === "maker")
        return Promise.reject(new Error("Maker is unavailable"));
      return Promise.resolve({
        baseUrl: `https://grove-preview.invalid/${agentId}`,
        fetch: unsupported,
        close: () => Promise.resolve(),
      });
    },
    createClient: ({ baseUrl }) => {
      if (scenario === "runtime-thinking")
        return createSessionClient({ baseUrl });
      const agentId = new URL(baseUrl).pathname.slice(1);
      return {
        deleteSession: (sessionId) => {
          memberInbox.remove(agentId, sessionId);
          return Promise.resolve(true);
        },
        createSession: (requestId?: string) => {
          // A new Team's host replays a request ID as the Session it made and
          // makes a new Session for another: the first conversation is
          // `<agent>-new`, a later one `<agent>-new-2`, and so on.
          if (scenario === "starter" && requestId !== undefined) {
            const known = startedSessions.get(requestId);
            if (known !== undefined) return Promise.resolve(known);
            const id =
              startedSessions.size === 0
                ? `${agentId}-new`
                : `${agentId}-new-${String(startedSessions.size + 1)}`;
            startedSessions.set(requestId, id);
            startedAt.set(id, Date.now());
            return Promise.resolve(id);
          }
          // A request that answers late: the new conversation is in view, empty,
          // while its Session is made.
          if (scenario === "start-slow-open")
            return new Promise((resolve) => {
              const answer = () => {
                resolve(`${agentId}-new`);
              };
              const gate = globalThis.groveSlowOpen;
              if (gate) gate.answerStart = answer;
              else setTimeout(answer, 2500);
            });
          if (
            (scenario === "start-failed" || scenario === "start-failed-open") &&
            !failedStart
          ) {
            failedStart = true;
            return Promise.reject(new Error("Session creation request failed"));
          }
          return Promise.resolve(`${agentId}-new`);
        },
        session: (sessionId) => {
          const sharedKey = `${agentId}/${sessionId}`;
          const shared = sharedSessions.get(sharedKey);
          if (shared !== undefined) return shared;
          const index = Number(sessionId.slice(sessionId.lastIndexOf("-") + 1));
          const session = previewSession(
            sessionId,
            Number.isInteger(index) ? previewStatus(agentId, index) : "idle",
            scenario,
            (state, at) => {
              const current =
                memberInbox.current(agentId, sessionId) ??
                // The owner adds a new Team's first conversation to its inbox
                // when the first turn starts.
                (scenario === "starter"
                  ? ({
                      agentId,
                      sessionId,
                      title: "New conversation",
                      createdAt: startedAt.get(sessionId) ?? at,
                      lastActivityAt: at,
                      state: "running",
                    } satisfies MemberInboxSession)
                  : undefined);
              if (!current || current.state === "unavailable") return;
              const changed = { ...current, state, lastActivityAt: at };
              const report = () => {
                memberInbox.push([
                  state === "done" ? { ...changed, settledAt: at } : changed,
                ]);
              };
              const lag = globalThis.groveInboxLagMs;
              if (state === "done" && lag !== undefined)
                setTimeout(report, lag);
              else report();
              // A different Session gains attention after the third turn.
              const foreign = memberInbox.current("maker", "maker-5");
              if (state === "done") previewTurns += 1;
              if (
                state === "done" &&
                previewTurns === 3 &&
                foreign &&
                foreign.state !== "unavailable"
              )
                memberInbox.push([
                  {
                    ...foreign,
                    state: "needs_you",
                    lastActivityAt: at,
                    settledAt: at,
                  },
                ]);
            },
            scenario === "fork"
              ? {
                  kept: forkedTranscripts.get(sessionId),
                  create: (messages) => {
                    const forkedId = `${agentId}-fork-${String(forkedTranscripts.size + 1)}`;
                    // Fresh identities, as a committed fork copies its rows.
                    forkedTranscripts.set(
                      forkedId,
                      messages.map((message) => ({
                        ...message,
                        id: `${forkedId}:${message.id}`,
                      })),
                    );
                    const source = memberInbox.current(agentId, sessionId);
                    const at = Date.now();
                    memberInbox.push([
                      {
                        agentId,
                        sessionId: forkedId,
                        title: `Fork: ${
                          source === undefined || source.state === "unavailable"
                            ? "Conversation"
                            : source.title
                        }`,
                        createdAt: at,
                        lastActivityAt: at,
                        settledAt: at,
                        // Grove selects the fork the moment it exists.
                        visitedAt: at,
                        state: "done",
                      },
                    ]);
                    return forkedId;
                  },
                }
              : undefined,
          );
          if (scenario === "two-frames" || scenario === "starter")
            sharedSessions.set(sharedKey, session);
          if (homeSwitch)
            return {
              ...session,
              extension: (id) =>
                id === homeContract.id
                  ? {
                      call: (_command, input) => {
                        const { name } = z
                          .object({ name: z.string() })
                          .parse(input);
                        homes.set(agentId, name);
                        return Promise.resolve({
                          type: "done" as const,
                          notice: {
                            type: "success" as const,
                            message: "Home selected",
                          },
                        });
                      },
                    }
                  : session.extension(id),
            };
          // Grove seeds a conversation from its bounded read, then watches;
          // an unreadable Session fails both, as its owner would.
          const unreadable = (message: string): Session => ({
            ...session,
            read: () => Promise.reject(new Error(message)),
            watch: () => Promise.reject(new Error(message)),
          });
          // The real frames a Hub Agent session sent while its command ran.
          if (scenario === "live-tool-output")
            return replayLiveToolOutput(session);
          // The new conversation opens slowly, after its Session was made.
          if (scenario === "start-slow-open" && sessionId.endsWith("-new"))
            return {
              ...session,
              read: async () => {
                const gate = globalThis.groveSlowOpen;
                if (gate)
                  await new Promise<void>((resolve) => {
                    if (gate.historyAnswered) resolve();
                    else gate.waitingReads.push(resolve);
                  });
                else await new Promise((resolve) => setTimeout(resolve, 3000));
                return session.read();
              },
            };
          if (scenario === "conversation-loading")
            return {
              ...session,
              read: () => new Promise(() => undefined),
              watch: () => new Promise(() => undefined),
            };
          if (scenario === "conversation-unavailable")
            return unreadable(
              "This conversation is temporarily unavailable. Try again when your Agent reconnects.",
            );
          if (unavailableSessionIds.includes(sessionId))
            return unreadable("Session baseline unavailable");
          return scenario === "baseline-error" && agentId === "maker"
            ? unreadable("Maker conversation is unavailable")
            : session;
        },
        close: () => Promise.resolve(),
      };
    },
  } satisfies InboxServices;
  return {
    capabilities,
    connection: scenario === "disconnected" ? null : connection,
    storage,
    services,
    /** What the host tells the frame about whether it can be seen. */
    setVisibility: (visibility: "hidden" | "visible") => {
      appContext.update({ ...appContext.get(), visibility });
    },
    updateOpenRequest: (next: AppOpenRequest | null) => {
      appContext.update({ ...appContext.get(), openRequest: next });
    },
  };
}
