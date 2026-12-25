import { msw, type Story, type StoryDefault } from "@ladle/react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { mountApp } from "@fungi.computer/agar-browser/react";
import { createQueryClient } from "@fungi.computer/agar/query";
import {
  issueIndexRead,
  type AppIssueIndexHandle,
} from "@fungi.computer/agar/issues";
import {
  appStorage,
  AppStorageError,
  type AppStorage,
} from "@fungi.computer/agar/storage";
import { appsOpen, type AppOpenInput } from "@fungi.computer/agar/apps";
import { InboxApp } from "../src/inbox.js";
import type { GroveLayout } from "../src/grove-layout.js";
import {
  admittedPrompts,
  createGroveFixture,
  promptAttempts,
  type GroveScenario,
  publishedGameFixture,
} from "./fixtures.js";
import {
  createCapabilityRegistry,
  type AppOpenRequest,
  type AppRoot,
  type SetupState,
} from "@fungi.computer/agar";
import { useWorkbenchStatusBar } from "./status-bar.fixture.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Grove" } satisfies StoryDefault;

function savedLayoutStorage(saved: GroveLayout): AppStorage {
  return {
    read: () =>
      Promise.resolve({
        value: saved,
        source: "member",
        team: null,
        member: { value: saved, revision: 1 },
        canWriteTeam: false,
      }),
    write: () => Promise.resolve({ revision: 2 }),
    reset: () => Promise.resolve({ revision: 2 }),
    claim: ({ value }) =>
      Promise.resolve({ value, revision: 2, claimed: true }),
    watch: () => Promise.reject(new Error("The workbench does not watch")),
  };
}

function withSavedLayout(
  base: AppRoot["capabilities"],
  saved: GroveLayout,
): AppRoot["capabilities"] {
  const registry = createCapabilityRegistry();
  registry.provide(appStorage, savedLayoutStorage(saved));
  return {
    version: base.version,
    subscribe: (listener) => base.subscribe(listener),
    has: (contract) => registry.has(contract) || base.has(contract),
    require: (contract) =>
      registry.has(contract)
        ? registry.require(contract)
        : base.require(contract),
  };
}

/** The host answers "Open in Grove" by reporting what it was asked to open. */
function withOpenApp(
  base: AppRoot["capabilities"],
  open: (input: AppOpenInput) => void,
): AppRoot["capabilities"] {
  const registry = createCapabilityRegistry();
  registry.provide(appsOpen, {
    open: (input) => {
      open(input);
      return Promise.resolve();
    },
    role: () => Promise.resolve({ displayName: "Grove" }),
  });
  return {
    version: base.version,
    subscribe: (listener) => base.subscribe(listener),
    has: (contract) => registry.has(contract) || base.has(contract),
    require: (contract) =>
      registry.has(contract)
        ? registry.require(contract)
        : base.require(contract),
  };
}

/** Metadata enters at the native host capability, never as board props. */
function withIssueIndex(
  base: AppRoot["capabilities"],
): AppRoot["capabilities"] {
  const state: Awaited<ReturnType<AppIssueIndexHandle["status"]>> = {
    snapshot: {
      repository: "team-tracker",
      commit: "a".repeat(40),
      indexedAt: Date.now(),
      report: {
        schemaVersion: 1,
        status: "pass",
        issues: [],
        frontier: [],
        diagnostics: [],
        records: (
          [
            "needs-triage",
            "needs-info",
            "ready-for-agent",
            "ready-for-human",
            "in-progress",
            "resolved",
            "wontfix",
          ] as const
        ).map((status, index) => ({
          id: `garden-${String(index + 1)}`,
          title: [
            "Review planting plan",
            "Clarify watering schedule",
            "Recover Grove Issues",
            "Review seed inventory",
            "Build garden map",
            "Label the raised beds",
            "Retire the old greenhouse",
          ][index],
          status,
          priority: index === 2 ? "p1" : "p2",
          assignee: index === 2 ? "Sol" : null,
          areas: ["Garden"],
          blocked_by: [],
          blocked: index === 1,
          path: `issues/garden/${String(index + 1)}.md`,
        })),
      },
    },
    validation: {
      repository: "team-tracker",
      commit: "b".repeat(40),
      state: "queued",
      attempts: 0,
      failure: null,
      diagnostics: [],
    },
  };
  const registry = createCapabilityRegistry();
  registry.provide(
    issueIndexRead,
    issueIndexRead.schema.parse({
      list: () =>
        Promise.resolve(state.snapshot === null ? [] : [state.snapshot]),
      status: () => Promise.resolve(state),
    }),
  );
  return {
    version: base.version,
    subscribe: (listener) => base.subscribe(listener),
    has: (contract) => registry.has(contract) || base.has(contract),
    require: (contract) =>
      registry.has(contract)
        ? registry.require(contract)
        : base.require(contract),
  };
}

function Workbench({
  scenario = "inbox",
  narrow = false,
  tile = false,
  floating = false,
  fullBleed = false,
  openRequest = null,
  unavailableSessionIds = [],
  models,
  keyConnects,
  openBilling,
  savedLayout,
  issueIndex = false,
  computerQueue,
}: {
  issueIndex?: boolean;
  scenario?: GroveScenario;
  narrow?: boolean;
  tile?: boolean;
  /** A narrow floating window: the frame is as wide as the viewport (380 to 480px). */
  floating?: boolean;
  /** Fill the viewport when the study itself is the README screenshot. */
  fullBleed?: boolean;
  openRequest?: AppOpenRequest | null;
  unavailableSessionIds?: readonly string[];
  /** The host's setup fact; omit for a host that does not say. */
  models?: SetupState;
  /** Whether adding a key in Settings connects a model. */
  keyConnects?: boolean;
  openBilling?: () => Promise<void>;
  /** The member's rail layout the host App storage already holds. */
  savedLayout?: GroveLayout;
  /** The first Computer waits behind this many starts, itself included. */
  computerQueue?: number;
}) {
  const [fixture] = useState(() =>
    createGroveFixture(
      scenario,
      openRequest,
      unavailableSessionIds,
      models,
      openBilling,
      keyConnects,
      computerQueue,
    ),
  );
  const { status, bar } = useWorkbenchStatusBar();
  const [opened, setOpened] = useState<AppOpenInput | null>(null);
  const connection = useMemo(
    () =>
      fixture.connection === null
        ? null
        : {
            ...fixture.connection,
            capabilities: withOpenApp(
              issueIndex
                ? withIssueIndex(fixture.connection.capabilities)
                : savedLayout === undefined
                  ? fixture.connection.capabilities
                  : withSavedLayout(
                      fixture.connection.capabilities,
                      savedLayout,
                    ),
              setOpened,
            ),
            ui: { ...fixture.connection.ui, ...status },
          },
    [fixture, status, savedLayout, issueIndex],
  );
  const theme = useSyncExternalStore(
    (onChange) =>
      fixture.connection?.theme.subscribe(onChange) ?? (() => undefined),
    () => fixture.connection?.theme.get(),
  );
  const [queryClient] = useState(createQueryClient);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) throw new Error("Grove workbench mount is missing");
    return mountApp(element, { name: "Grove", queryClient }, () => (
      <InboxApp {...fixture} connection={connection} />
    ));
  }, [fixture, connection, queryClient]);
  return (
    <div
      className={
        fullBleed
          ? "fixed inset-0"
          : `mx-auto w-full ${narrow ? "max-w-[24rem]" : floating ? "max-w-full" : tile ? "max-w-[30.625rem]" : "max-w-[76rem]"}`
      }
    >
      <div
        className={`flex flex-col ${fullBleed ? "h-full" : tile ? "h-[20.625rem]" : floating ? "h-[36rem]" : "h-[calc(100dvh-2*var(--spacing-xl))] min-h-96"}`}
        data-theme={theme}
      >
        <div
          className="min-h-0 flex-1"
          style={{ contain: "layout" }}
          ref={root}
        />
        {bar}
      </div>
      {opened === null ? null : (
        <p role="status" data-opened-grove>
          Grove opened:{" "}
          {opened.intent.kind === "navigate"
            ? opened.intent.params
                .map((param) => `${param.key}=${param.value}`)
                .join(" ")
            : "compose"}
        </p>
      )}
    </div>
  );
}

export const Inbox = () => <Workbench />;
export const Issues = () => <Workbench issueIndex />;
/** A read-only model label must yield to the phone composer's Send key. */
export const LongModel = () => <Workbench scenario="long-model" />;
/** A host-admitted Agent catalog powers the pane's one /model picker. */
export const ModelPicker = () => (
  <Workbench
    scenario="model-picker"
    openRequest={{
      kind: "navigate",
      requestId: "model-picker-preview",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);
export const CommandRetry = () => <Workbench scenario="command-retry" />;
/** An open conversation streams while a foreign Session gains attention. */
export const StableInbox = () => (
  <Workbench
    scenario="stable-inbox"
    openRequest={{
      kind: "navigate",
      requestId: "stable-inbox-preview",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);
/** A saved hidden conversation list must still offer a way back. */
export const ListHiddenSaved = () => (
  <Workbench
    savedLayout={{ agentRailOpen: true, listRailOpen: false, listWidth: 320 }}
  />
);
export const Websites = () => <Workbench scenario="websites" />;
export const WebsitesHeld = () => <Workbench scenario="websites-held" />;
export const WebsitesCollision = () => (
  <Workbench scenario="websites-collision" />
);
export const ThousandConversations = () => <Workbench scenario="thousand" />;
export const Narrow = () => <Workbench narrow />;
/** Grove in a narrow floating window: one column, a way back, a full-width composer. */
export const Floating = () => <Workbench floating />;
/** A third of a tiled desktop: a wide screen around a 490x330 Grove window. */
export const Tile = () => <Workbench tile />;
/** A tile too short for the setup steps: the setup card scrolls. */
export const TileNoModel = () => (
  <Workbench tile scenario="no-agents" models="missing" />
);
export const Loading = () => <Workbench scenario="loading" />;
export const EmptyConversations = () => <Workbench scenario="empty" />;
export const FailedStart = () => <Workbench scenario="start-failed" />;
export const FailedStartOpen = () => (
  <Conversation scenario="start-failed-open" />
);
export const StartSlowOpen = () => <Conversation scenario="start-slow-open" />;
export const SellerClosed = () => <Workbench scenario="seller-closed" />;
export const SafetyNotice = () => <Workbench scenario="safety-notice" />;
export const NoAgents = () => <Workbench scenario="no-agents" />;
export const NoAgentAccess = () => <Workbench scenario="no-agent-access" />;
export const DirectoryRetry = () => <Workbench scenario="unavailable" />;
export const InboxRetry = () => <Workbench scenario="inbox-retry" />;
export const LiveUpdates = () => <Workbench scenario="live" />;
export const RowStates = () => <Workbench scenario="row-states" />;
export const FailedOpen = () => <Workbench scenario="open-error" />;
export const FailedBaseline = () => <Workbench scenario="baseline-error" />;
export const Disconnected = () => <Workbench scenario="disconnected" />;
export const ArchiveAppRefused = () => (
  <Workbench scenario="archive-app-refused" />
);
export const ArchiveUnreadable = () => (
  <Workbench scenario="archive-unreadable" />
);
export const DeepLink = () => (
  <Workbench
    openRequest={{
      kind: "navigate",
      requestId: "grove-browser-open-session",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);
export const SubAgents = () => (
  <Workbench
    scenario="subagents"
    openRequest={{
      kind: "navigate",
      requestId: "grove-browser-open-subagents",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);
export const RecurringAsks = () => (
  <Workbench
    scenario="almanac"
    openRequest={{
      kind: "navigate",
      requestId: "grove-browser-open-almanac",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);
export const MissingSession = () => (
  <Workbench
    openRequest={{
      kind: "navigate",
      requestId: "grove-browser-missing-session",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gone-session" },
      ],
    }}
    unavailableSessionIds={["gone-session"]}
  />
);
export const PublishedGame: Story = () => (
  <Workbench
    scenario="published-game"
    openRequest={{
      kind: "navigate",
      requestId: "grove-published-game",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/** An active turn plus two queued messages, with a slow cancellation reply. */
export const QueuedCancel = () => <Conversation scenario="queued-cancel" />;

/** Paused owner queue for native browser recall and edited-resend proof. */
export const QueuedRecall = () => (
  <Workbench
    scenario="queued-recall"
    openRequest={{
      kind: "navigate",
      requestId: "grove-recall",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/** The retained pre-sides conversation, reviewed in light and dark. */
export const SimpleTimeline = ({
  fullBleed = false,
}: {
  fullBleed?: boolean;
}) => (
  <Workbench
    fullBleed={fullBleed}
    scenario="timeline"
    openRequest={{
      kind: "navigate",
      requestId: "grove-timeline",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/** A Prints panel in chat: the picture inline and Open in Prints below it. */
export const PrintsPanel = () => (
  <Workbench
    scenario="prints-panel"
    openRequest={{
      kind: "navigate",
      requestId: "grove-prints-panel",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/** An Agent that read a saved image back: the picture shows in the thread. */
export const ReadBackImage = () => (
  <Workbench
    scenario="read-back-image"
    openRequest={{
      kind: "navigate",
      requestId: "grove-read-back-image",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/** One of each owner state in the list; the rest seen. */
export const OwnerStates = () => <Workbench scenario="owner-states" />;
/** The same states beside an open conversation. */
export const OwnerStatesConversation = () => (
  <Workbench
    scenario="owner-states"
    openRequest={{
      kind: "navigate",
      requestId: "grove-owner-states-conversation",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);
/** Many rows waiting, failed, finished and working across three Agents. */
export const ManyWaiting = () => <Workbench scenario="many-waiting" />;
/** Everything seen and nothing running: no badges. */
export const InstructionsStarting = () => (
  <Workbench scenario="instructions-starting" />
);
export const InstructionsRefused = () => (
  <Workbench scenario="instructions-refused" />
);
export const AllClear = () => <Workbench scenario="all-clear" />;
PublishedGame.msw = [
  msw.http.get("https://games.example.test/api/games/tiny-frog-hop", () =>
    msw.HttpResponse.json({ game: publishedGameFixture }),
  ),
];

function Conversation({
  scenario = "inbox",
  sessionId = "gardener-1",
}: {
  scenario?: GroveScenario;
  sessionId?: string;
}) {
  return (
    <Workbench
      scenario={scenario}
      openRequest={{
        kind: "navigate",
        requestId: `grove-${scenario}`,
        params: [
          { key: "agent", value: "gardener" },
          { key: "session", value: sessionId },
        ],
      }}
    />
  );
}
export const ConversationReply = () => <Conversation />;
export const ForkFromMessage = () => <Conversation scenario="fork" />;
export const AdmissionRetry = () => <Conversation scenario="admission-retry" />;
/** A completed Session while the bulk inbox still reports the previous run. */
export const ConversationAnsweredInboxLag = () => (
  <Conversation scenario="conversation-answered-inbox-lag" />
);
export const ConversationThinking = () => (
  <Conversation sessionId="gardener-0" />
);
export const ConversationQueued = () => (
  <Conversation scenario="conversation-queued" />
);
export const ConversationEmpty = () => (
  <Conversation scenario="conversation-empty" />
);
export const ConversationLoading = () => (
  <Conversation scenario="conversation-loading" />
);
export const ConversationUnavailable = () => (
  <Conversation scenario="conversation-unavailable" />
);
export const ConversationFailed = () => (
  <Conversation scenario="conversation-failed" />
);
export const FailedTurnRetry = () => (
  <Conversation scenario="failed-turn-retry" />
);
export const CreditRefused = () => <Conversation scenario="credit-refused" />;
export const ConversationInterrupted = () => (
  <Conversation scenario="conversation-interrupted" />
);
export const ConversationCancelled = () => (
  <Conversation scenario="conversation-cancelled" />
);

/** First run, no model: the purpose line and the one fix. */
export const FirstRunNoModel = () => (
  <Workbench scenario="no-agents" models="missing" />
);
/** An Agent exists but no model is connected. */
export const AgentNoModel = () => (
  <Workbench scenario="empty" models="missing" keyConnects />
);
/** Returning with saved conversations and no model: the list is there as ever. */
export const ReturnVisitNoModel = () => <Workbench models="missing" />;
/** A model is connected and nothing is open yet: Grove opens a conversation. */
export const FirstRunReady = () => (
  <Workbench scenario="empty" models="ready" />
);
/** Inside a conversation with no model: the card offers one, and a message waits in the box. */
export const ConversationNoModel = () => (
  <Workbench
    scenario="conversation-empty"
    models="missing"
    keyConnects
    openRequest={{
      kind: "navigate",
      requestId: "grove-conversation-empty",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/** Losing a model keeps saved conversation history and one setup action. */
export const ConversationHistoryNoModel = () => (
  <Workbench
    models="missing"
    openRequest={{
      kind: "navigate",
      requestId: "grove-history-no-model",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/**
 * A running command's output tail. The frames are the real session frames the
 * Hub's Agent sent while a command ran on its Computer (captured by
 * apps/hub test:grove-live-output); the proof steps them one at a time.
 */
export const LiveToolOutput = () => (
  <Workbench
    scenario="live-tool-output"
    models="ready"
    openRequest={{
      kind: "navigate",
      requestId: "grove-live-tool-output",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

/** A real funding refusal keeps the creation draft and delegates Billing to its host. */
export function UnfundedTeam() {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Workbench
        scenario="unfunded"
        openBilling={() => {
          setOpened(true);
          return Promise.resolve();
        }}
      />
      {opened ? <p role="status">Billing opened</p> : null}
    </>
  );
}

/**
 * A new Team's Grove open in two frames at once (two tabs, or two devices): the
 * same Agent, Sessions and storage. `member` makes the second frame a member
 * who may not run setup. The setup prompt must reach the Agent once.
 */
function SetupFrames({
  member = false,
  preclaimed = false,
  single = false,
}: {
  member?: boolean;
  /** One frame only, as a person has Grove open on a new Team. */
  single?: boolean;
  /** The claim was made for the first conversation, then the page reloaded before the prompt went out. */
  preclaimed?: boolean;
}) {
  const [fixture] = useState(() => {
    const created = createGroveFixture(
      "starter",
      null,
      [],
      "ready",
      undefined,
      false,
      undefined,
      true,
    );
    if (preclaimed)
      void created.storage.claim({
        key: "setup-prompt",
        scope: "team",
        value: {
          requestId: "claimed-before-reload",
          sessionId: "shiitake-new",
        },
      });
    return created;
  });
  const [generation, setGeneration] = useState(0);
  // The host's status bar, where a narrow window's way back to the list lives.
  const { status, bar } = useWorkbenchStatusBar();
  const statusRef = useRef(status);
  statusRef.current = status;
  const first = useRef<HTMLDivElement>(null);
  const second = useRef<HTMLDivElement>(null);
  const [sent, setSent] = useState(admittedPrompts.length);
  const [attempts, setAttempts] = useState(promptAttempts.length);
  useEffect(() => {
    admittedPrompts.length = 0;
    promptAttempts.length = 0;
    setSent(0);
    setAttempts(0);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => {
      setSent(admittedPrompts.length);
      setAttempts(promptAttempts.length);
    }, 100);
    return () => {
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    const mount = (element: HTMLDivElement | null, asMember: boolean) => {
      if (!element || !fixture.connection) throw new Error("Missing frame");
      const base = fixture.connection;
      const storage: AppStorage = asMember
        ? {
            ...fixture.storage,
            claim: (input) =>
              input.scope === "team"
                ? Promise.reject(new AppStorageError("owner_required"))
                : fixture.storage.claim(input),
          }
        : fixture.storage;
      const registry = createCapabilityRegistry();
      registry.provide(appStorage, storage);
      const connection: AppRoot = {
        ...base,
        ui: { ...base.ui, ...statusRef.current },
        capabilities: {
          version: base.capabilities.version,
          subscribe: (listener) => base.capabilities.subscribe(listener),
          has: (contract) =>
            registry.has(contract) || base.capabilities.has(contract),
          require: (contract) =>
            registry.has(contract)
              ? registry.require(contract)
              : base.capabilities.require(contract),
        },
      };
      return mountApp(
        element,
        { name: "Grove", queryClient: createQueryClient() },
        () => <InboxApp {...fixture} connection={connection} />,
      );
    };
    const stops = [
      mount(first.current, false),
      ...(single ? [] : [mount(second.current, member)]),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [fixture, member, generation, single]);
  const deleteAll = async () => {
    const client = fixture.services.createClient({
      baseUrl: "https://grove-preview.invalid/shiitake",
      fetch: () => Promise.reject(new Error("Local Agent must not fetch")),
    });
    await client.deleteSession("shiitake-new");
    setGeneration((value) => value + 1);
  };
  return (
    <div className="flex h-[calc(100dvh-2*var(--spacing-xl))] min-h-96 flex-col gap-md">
      <output aria-label="Setup prompts sent" data-prompts={sent}>
        {sent}
      </output>
      <output aria-label="Setup prompt requests" data-attempts={attempts}>
        {attempts}
      </output>
      <button
        type="button"
        onClick={() => {
          setGeneration((value) => value + 1);
        }}
      >
        Reload frames
      </button>
      <button type="button" onClick={() => void deleteAll()}>
        Delete every conversation and reload
      </button>
      <div className="flex min-h-0 flex-1 gap-md">
        <div className="min-w-0 flex-1" data-frame="first" ref={first} />
        {single ? null : (
          <div className="min-w-0 flex-1" data-frame="second" ref={second} />
        )}
      </div>
      {single ? bar : null}
    </div>
  );
}
export const SetupTwoFrames = () => <SetupFrames />;
/** One Grove frame on a new Team: the window the staging journey drives. */
export const SetupOneFrame = () => <SetupFrames single />;
export const SetupOwnerAndMember = () => <SetupFrames member />;
/** The claim was made, then the page reloaded before the prompt was sent. */
export const SetupClaimedBeforeSend = () => <SetupFrames preclaimed />;

export const ConversationCompacting = () => (
  <Conversation scenario="conversation-compacting" sessionId="gardener-0" />
);
export const ConversationModelRetry = () => (
  <Conversation scenario="conversation-model-retry" sessionId="gardener-0" />
);
export const ConversationModelFailing = () => (
  <Conversation scenario="conversation-model-failing" sessionId="gardener-0" />
);

export const ConversationRestarted = () => (
  <Conversation scenario="conversation-restarted" sessionId="gardener-0" />
);

/** Real SQLite/HTTP Session; start the runtime thinking browser fixture first. */
export const RuntimeThinking = () => (
  <Workbench
    scenario="runtime-thinking"
    openRequest={{
      kind: "navigate",
      requestId: "runtime-thinking",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }}
  />
);

export const HomeSwitch: Story = () => <Workbench scenario="home-switch" />;

export const HomeUpgradeFailed: Story = () => (
  <Workbench scenario="home-upgrade-failed" />
);

export const HomeUpgradePending: Story = () => (
  <Workbench scenario="home-upgrade-pending" />
);
