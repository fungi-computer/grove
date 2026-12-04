import {
  conversationFailureMessage,
  conversationStartFailure,
  ReloadChat,
} from "./lost-module.js";
import { failureMessage } from "@fungi.computer/agar/errors";
import type { AppIdentity, AppRoot } from "@fungi.computer/agar";
import {
  agentManage,
  agentSessionWrite,
  type AppAgent,
} from "@fungi.computer/agar/agents";
import { appsOpen, type AppOpenInput } from "@fungi.computer/agar/apps";
import { queryKeys } from "@fungi.computer/agar/query";
import { appStorage } from "@fungi.computer/agar/storage";
import { useAppContext } from "@fungi.computer/agar/react";
import { Button } from "@fungi.computer/caps/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { Status } from "@fungi.computer/caps/components/status";
import { computerQueueNotice } from "@fungi.computer/agar/computer-contracts";
import { FailureLine } from "@fungi.computer/caps/components/failure-line";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { useComposer } from "@fungi.computer/parakeet";
import { AgentHead } from "./agent-head.js";
import {
  createConversationView,
  ConversationCodeUnavailable,
  type ConversationTarget,
  initialViewState,
  shownConversation,
  openingTarget,
  paneLocked,
  type ConversationViewSnapshot,
} from "@fungi.computer/parakeet/conversation-view";
import { createWhistle } from "@fungi.computer/whistle";
import { useQueryClient } from "@tanstack/react-query";
import { correlationKey } from "@fungi.computer/cairn";
import { Ellipsis } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  chatStatusIds,
  FloatingChatContext,
  floatingStatusItems,
  newConversationOption,
  useFloatingChat,
  type FloatingStatus,
} from "./floating-chat.js";
import { HeadLoading } from "./head-loading.js";
import {
  StartingConversation,
  draftFor,
  handOffCreated,
  useStartHandoff,
  useStartingDraft,
  type TargetedDraft,
} from "./starting-conversation.js";
import { showConversationToast } from "./conversation-toast.js";
import {
  Conversation,
  preloadConversation,
  defaultServices,
  groveAgentAccess,
  sessionCreateRequests,
  withAgentClient,
  type InboxServices,
} from "./conversation.js";
import {
  agentLabel,
  buildInboxView,
  defaultAgent,
  isUnseen,
} from "./inbox-model.js";
import { useConversationData } from "./queries.js";
import { firstSessionRequestId } from "./first-session.js";
import { useWebsiteConversations } from "./website-conversations.js";

/** One opener: the short label on the button, and the full prompt it sends. */
export type PersonaChip = Readonly<{ label: string; prompt: string }>;

/** The openers an empty conversation offers; each sends its whole prompt. */
export const personaChips: readonly PersonaChip[] = [
  {
    label: "Set me up",
    // Short on purpose: it is the first bubble and the Inbox title. The starter
    // Agent's setup-fungi skill holds the interview, plan and approval script.
    prompt: "Set me up",
  },
  {
    label: "Help me set up my Oyster",
    prompt:
      "Help me set up my Oyster, Fungi running on my own machine. First ask what I'm installing it on (Mac, Linux, or a server). Then take me through the official install from docs.fungi.computer one step at a time. Give me one command, wait until I say it worked, then the next. Never guess a command. Finish by checking that my Oyster answers, and tell me what to do next.",
  },
  {
    label: "Make an image or video",
    prompt:
      "I want to make an image or a short video. Ask me what it's for and offer three style options to pick from. Then make a quick first draft in Prints and show it to me. After that, ask what to change. Save the style I like in your AGENTS.md so you remember it.",
  },
  {
    label: "Work on my code",
    prompt:
      "I want help with a code project. Ask for the repo link, or help me connect GitHub if it's private. Then clone it onto your Computer and read it: the README, build, test and CI files. Write an AGENTS.md for the project with the exact build and test commands, then tell me the three most useful things you learned and suggest one small first task.",
  },
];

export type ChatGillProps = Readonly<{
  connection: AppRoot | null;
  services?: InboxServices;
  /**
   * A Free Team's credit left, formatted by the host, such as "$1.00". Absent
   * on Pro, on Oyster, or when the host does not say; the widget then shows no
   * footer.
   */
  credit?: string | undefined;
  /** Open the host's payment sheet over the dashboard. */
  openFunding?: (() => void) | undefined;
  /**
   * The host floats this chat and draws the Agent's avatar and the header
   * actions itself, so the widget leaves its own header and avatars out.
   */
  floating?: boolean | undefined;
  /**
   * The host mounted the floating chat collapsed. It counts as seen only once
   * the host has hidden it and shown it again, so a collapsed reload never
   * records a visit in the moment before the host's first visibility report.
   */
  collapsed?: boolean | undefined;
}>;

type OpenParams = Extract<
  AppOpenInput["intent"],
  { kind: "navigate" }
>["params"];

/** The request that opens full Grove at this conversation, or at its home. */
function openInGroveInput(
  identity: Pick<AppIdentity, "appId">,
  params: OpenParams,
): AppOpenInput {
  return { appId: identity.appId, intent: { kind: "navigate", params } };
}

/** The conversation's own address in Grove's navigate params. */
function conversationParams(
  conversation: Readonly<{ agentId: string; sessionId: string }>,
): OpenParams {
  return [
    { key: "agent", value: conversation.agentId },
    { key: "session", value: conversation.sessionId },
  ];
}

const emptySnapshot: ConversationViewSnapshot = {
  state: initialViewState,
  error: null,
};
const subscribeNothing = (): (() => void) => () => undefined;

export function ChatGillApp(props: ChatGillProps): React.JSX.Element {
  return (
    <FloatingChatContext.Provider value={props.floating === true}>
      <ChatGill
        key={JSON.stringify(queryKeys.of(props.connection))}
        {...props}
      />
    </FloatingChatContext.Provider>
  );
}

/**
 * What a floating host draws for this chat, told through the status items:
 * the Agent's activity, name and avatar for its button and header, when the
 * conversation last settled so its dot can show, and the header's actions.
 */
function useFloatingStatus({
  connection,
  enabled,
  status,
  onOpenInGrove,
  onNewConversation,
}: {
  connection: AppRoot | null;
  enabled: boolean;
  status: FloatingStatus;
  onOpenInGrove: () => void;
  onNewConversation: () => void;
}) {
  const actions = useRef({ onOpenInGrove, onNewConversation });
  actions.current = { onOpenInGrove, onNewConversation };
  const ui = connection?.ui ?? null;
  useEffect(() => {
    if (!enabled || ui === null) return;
    return ui.onStatusAction((action) => {
      if (action.itemId === chatStatusIds.openInGrove)
        actions.current.onOpenInGrove();
      else if (
        action.itemId === chatStatusIds.options &&
        action.optionId === newConversationOption
      )
        actions.current.onNewConversation();
      else return false;
      return true;
    });
  }, [enabled, ui]);
  const { agentId, activity, unread, canOpenGrove, canStart } = status;
  useEffect(() => {
    if (!enabled || ui === null) return;
    void ui
      .reportStatus(
        floatingStatusItems({
          agentId,
          activity,
          unread,
          canOpenGrove,
          canStart,
        }),
      )
      .catch((cause: unknown) => {
        console.error("Grove chat widget could not report its status", cause);
      });
  }, [enabled, ui, agentId, activity, unread, canOpenGrove, canStart]);
}

/** The room the greeting needs for its large head; a shorter tile drops the head. */
const heroHeight = 260;

/** Whether the element has less height to use than the limit, in pixels. */
function useShorterThan(limit: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [short, setShort] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Test DOMs without layout have no ResizeObserver.
    const observer =
      "ResizeObserver" in globalThis
        ? new ResizeObserver(([entry]) => {
            setShort(entry.contentRect.height < limit);
          })
        : undefined;
    observer?.observe(element);
    return () => {
      observer?.disconnect();
    };
  }, [limit]);
  return [ref, short] as const;
}

/** The persona chips and greeting an empty conversation shows. */
function ChatGillGreeting({
  agent,
  onPrompt,
  disabled = false,
}: {
  agent: AppAgent | undefined;
  onPrompt: (prompt: string) => void;
  disabled?: boolean;
}) {
  const floating = useFloatingChat();
  const [space, short] = useShorterThan(heroHeight);
  const name = agent === undefined ? "your Agent" : agentLabel(agent);
  return (
    <div
      ref={space}
      className="chat-gill-empty flex h-full min-h-0 flex-col items-center justify-center gap-md overflow-y-auto px-md py-sm text-center"
    >
      {agent === undefined || short || floating ? null : (
        <AgentHead
          avatar={agent.avatar}
          className="chat-gill-hero"
          name={name}
          size={72}
        />
      )}
      <h2 className="text-lg font-semibold text-base-content">
        Hi, I’m {name}. What brings you here?
      </h2>
      <div
        aria-label="What brings you here?"
        className="flex flex-wrap justify-center gap-sm"
        role="group"
      >
        {personaChips.map(({ label, prompt }) => (
          <Button
            key={label}
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              onPrompt(prompt);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

function ChatGillEmpty({ agent }: { agent: AppAgent | undefined }) {
  const composer = useComposer();
  return (
    <ChatGillGreeting
      agent={agent}
      onPrompt={(text) => {
        composer.setDraft(text);
        composer.send();
      }}
    />
  );
}

/**
 * The host knows no model is connected, so no Agent can reply yet. The one
 * step is the host's own Settings; when a key is added the host publishes
 * `models: "ready"` and the widget moves on to the chips by itself.
 */
function ChatGillConnectModel({
  agent,
  connection,
}: {
  agent: AppAgent | undefined;
  connection: AppRoot;
}) {
  const name = agent === undefined ? "your Agent" : agentLabel(agent);
  const floating = useFloatingChat();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const addKey = async () => {
    setFailed(false);
    setOpening(true);
    try {
      setFailed((await connection.ui.openSetup("model")) !== "opened");
    } catch (cause: unknown) {
      console.error("Grove chat widget could not open model setup", cause);
      setFailed(true);
    } finally {
      setOpening(false);
    }
  };
  return (
    <div
      className="chat-gill-connect m-auto flex min-h-0 max-w-[24rem] flex-col items-center gap-md overflow-y-auto px-md py-sm text-center"
      data-chat-gill-connect-model
    >
      {agent === undefined || floating ? null : (
        <AgentHead
          avatar={agent.avatar}
          className="chat-gill-hero"
          name={name}
          size={72}
        />
      )}
      <h2 className="text-lg font-semibold text-base-content">
        Connect a model so {name} can reply
      </h2>
      <p className="text-sm text-dim">
        Use Cloudflare Workers AI, or a key from your own model provider. Your
        key stays on this Oyster.
      </p>
      <Button
        disabled={opening}
        onClick={() => {
          void addKey();
        }}
      >
        {opening ? "Opening Model keys…" : "Add a model key"}
      </Button>
      {failed ? (
        <FailureLine
          role="alert"
          message="Model keys could not open. Try opening them again."
          onRetry={() => {
            void addKey();
          }}
          onDismiss={() => {
            setFailed(false);
          }}
        />
      ) : null}
    </div>
  );
}

function ChatGill({
  connection,
  services = defaultServices,
  credit,
  openFunding,
  collapsed = false,
}: ChatGillProps): React.JSX.Element {
  const queryClient = useQueryClient();
  const appContext = useAppContext(connection);
  const tabVisible = useTabVisible();
  // Mounted collapsed: held until the host's first hidden report, so the
  // default "visible" before it never counts as the person seeing the chat.
  const [held, setHeld] = useState(collapsed);
  useEffect(() => {
    if (appContext?.visibility === "hidden") setHeld(false);
  }, [appContext?.visibility]);
  // Only a host that says so: one that publishes nothing never shows this.
  const modelsMissing = appContext?.setup?.models === "missing";
  // The Team's first Computer is waiting for room on a full host.
  const queuedComputer = appContext?.setup?.computer;
  const { directory, inbox } = useConversationData(connection);
  const websites = useWebsiteConversations(connection);
  const commands = useMemo(() => createWhistle(), []);
  const agents = directory.data ?? [];
  // The Team owner's default Agent: the starter, or the first one they own.
  const agent = defaultAgent(agents);
  const canWrite = connection?.capabilities.has(agentSessionWrite) ?? false;
  const canManage = connection?.capabilities.has(agentManage) ?? false;
  useEffect(() => {
    if (agent && !modelsMissing && services.renderConversation === undefined)
      preloadConversation();
  }, [agent, modelsMissing, services.renderConversation]);
  const view = useMemo(
    () =>
      connection === null
        ? null
        : createConversationView({ connection, queryClient, services }),
    [connection, queryClient, services],
  );
  useEffect(
    () => () => {
      view?.close();
    },
    [view],
  );
  const snapshot = useSyncExternalStore(
    view?.subscribe ?? subscribeNothing,
    view?.snapshot ?? (() => emptySnapshot),
  );
  const open = shownConversation(snapshot.state);
  const pending = openingTarget(snapshot.state);
  const creating = snapshot.state.creating !== null;
  const locked = paneLocked(snapshot.state);
  const startDraft = useStartingDraft();
  const { read: readStartDraft, clear: clearStartDraft } = startDraft;
  const [composeDraft, setComposeDraft] = useState<TargetedDraft | null>(null);
  const returnStartDraft = useCallback(
    (
      text: string,
      returnedTo: { agentId: string; sessionId: string } | null,
    ) => {
      // The new Session failed to open, and the open error already says why:
      // the text goes to the composer the person lands on.
      if (returnedTo)
        setComposeDraft({
          requestId: correlationKey(),
          text,
          target: returnedTo,
        });
    },
    [],
  );
  // A person's new conversation shows at once, empty, and stays until the
  // created one is open; what was typed moves into its composer then.
  const {
    showStarting: starting,
    begin: beginHandoff,
    handedOver,
    settle: settleHandoff,
  } = useStartHandoff({
    state: snapshot.state,
    error: snapshot.error,
    draft: startDraft,
    onFailed: returnStartDraft,
  });
  // A failed open is one toast naming its cause, never inline text in the
  // empty state. It shows once per failure.
  const toastUi = connection?.ui ?? null;
  const toastUiRef = useRef(toastUi);
  toastUiRef.current = toastUi;
  useEffect(() => {
    if (snapshot.error !== null)
      showConversationToast(toastUiRef.current, {
        variant: "error",
        message: conversationFailureMessage(snapshot.error),
      });
  }, [snapshot.error]);
  const [startFailure, setStartFailure] = useState<
    boolean | ConversationCodeUnavailable
  >(false);
  const [setupPrompt, setSetupPrompt] = useState<{
    requestId: string;
    text: string;
    send: true;
    target: ConversationTarget | null;
  } | null>(null);
  const startingFirst =
    snapshot.state.creating?.cause === "auto" ||
    (snapshot.state.view.kind === "opening" &&
      snapshot.state.view.cause === "auto");
  const [firstTarget, setFirstTarget] = useState<ConversationTarget | null>(
    null,
  );
  useEffect(() => {
    if (
      snapshot.error !== null ||
      (snapshot.state.view.kind === "opening" &&
        snapshot.state.view.cause !== "auto")
    ) {
      setFirstTarget(null);
      setSetupPrompt(null);
    }
  }, [snapshot.error, snapshot.state.view]);

  const latest = useMemo(() => {
    if (agent === undefined) return undefined;
    const websiteSessions = new Set(
      websites.rows.map(
        (row) => `${row.agentId}:${row.conversation.sessionId}`,
      ),
    );
    const rows = buildInboxView(
      agents,
      inbox.items.filter(
        (row) =>
          !("kind" in row) &&
          !websiteSessions.has(`${row.agentId}:${row.sessionId}`),
      ),
      agent.agentId,
    );
    return [...rows.active, ...rows.settled]
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      .at(0);
  }, [agent, agents, inbox.items, websites.rows]);

  const startConversation = useCallback(
    async (cause: "person" | "auto") => {
      if (!connection || !view || agent === undefined) return;
      const request = view.create(cause);
      if (!request.accepted || request.ticket === null) return;
      const ticket = request.ticket;
      if (cause === "person") {
        setSetupPrompt(null);
        setFirstTarget(null);
      }
      setStartFailure(false);
      try {
        const generate = () => sessionCreateRequests.request.generate();
        // The automatic first conversation shares one request with Grove's
        // window, so the two frames never make two Sessions.
        const requestId =
          cause === "auto" && connection.capabilities.has(appStorage)
            ? firstSessionRequestId(
                connection.capabilities.require(appStorage),
                generate,
              )
            : Promise.resolve(generate());
        // The claim and Agent connection are independent. Observe both
        // immediately, even when either fails before the other has opened.
        const [, sessionId] = await Promise.all([
          requestId,
          withAgentClient(connection, agent.agentId, services, async (client) =>
            client.createSession(await requestId),
          ),
        ]);
        const placed = handOffCreated(
          (target) => {
            beginHandoff(target);
            if (cause === "auto") {
              setFirstTarget(target);
              setSetupPrompt((prompt) =>
                prompt === null ? null : { ...prompt, target },
              );
            }
          },
          { agentId: agent.agentId, sessionId },
          () =>
            view.created(ticket, {
              agentId: agent.agentId,
              sessionId,
            }),
        );
        if (!placed.accepted) {
          beginHandoff(null);
          setSetupPrompt(null);
          setFirstTarget(null);
        }
        // Creation can beat the visibility feed; reload the owner snapshot.
        inbox.refresh();
      } catch (cause: unknown) {
        view.createFailed(request.ticket);
        // The person returns to the conversation they were in, with what they
        // typed kept in its composer.
        const kept = readStartDraft();
        const returnedTo = shownConversation(view.snapshot().state);
        if (returnedTo && kept.trim() !== "") {
          setComposeDraft({
            requestId: correlationKey(),
            text: kept,
            target: returnedTo,
          });
          clearStartDraft();
        }
        console.error(
          "Grove chat widget could not start a conversation",
          cause,
        );
        setStartFailure(
          cause instanceof ConversationCodeUnavailable ? cause : true,
        );
        setSetupPrompt(null);
        showConversationToast(connection.ui, {
          variant: "error",
          message: conversationFailureMessage(conversationStartFailure(cause)),
        });
      }
    },
    [
      agent,
      beginHandoff,
      clearStartDraft,
      connection,
      inbox.refresh,
      readStartDraft,
      services,
      view,
    ],
  );

  // Show the most recent conversation, or make the first one; once per Agent.
  const attempted = useRef<string | null>(null);
  const ready =
    connection !== null &&
    !directory.isPending &&
    inbox.status !== "loading" &&
    inbox.status !== "error" &&
    !websites.loading;
  useEffect(() => {
    if (!ready || !view || agent === undefined || !canWrite || modelsMissing)
      return;
    if (snapshot.state.view.kind !== "none" || creating) return;
    if (attempted.current === agent.agentId) return;
    attempted.current = agent.agentId;
    if (latest !== undefined)
      view.select(
        { agentId: agent.agentId, sessionId: latest.sessionId },
        "host",
      );
    else void startConversation("auto");
  }, [
    agent,
    canWrite,
    creating,
    latest,
    modelsMissing,
    ready,
    snapshot.state.view.kind,
    startConversation,
    view,
  ]);

  const openInGrove = useCallback(
    (params: OpenParams) => {
      if (!connection) return;
      void (async () => {
        try {
          await connection.capabilities
            .require(appsOpen)
            .open(openInGroveInput(connection.identity, params));
        } catch (cause: unknown) {
          console.error("Grove chat widget could not open Grove", cause);
          showConversationToast(connection.ui, {
            variant: "error",
            message: failureMessage("Grove could not be opened", cause),
          });
        }
      })();
    },
    [connection],
  );
  const canOpenGrove = connection?.capabilities.has(appsOpen) ?? false;
  const floating = useFloatingChat();
  const openRow = open
    ? inbox.items.find(
        (row) =>
          !("kind" in row) &&
          row.agentId === open.agentId &&
          row.sessionId === open.sessionId,
      )
    : undefined;
  const openState = openRow && "state" in openRow ? openRow.state : undefined;
  const headAgent = headAgentOf(open, agents) ?? agent;
  const openUnseen =
    floating &&
    openRow !== undefined &&
    "settledAt" in openRow &&
    isUnseen(openRow.settledAt, openRow.visitedAt);
  // Only a chat the person can see is visited: the host hides a collapsed
  // panel or a covered tile, and a background tab shows nothing, none of which
  // is the person seeing a reply.
  const seeing = appContext?.visibility === "visible" && tabVisible && !held;
  const visitedAgent = open?.agentId;
  const visitedSession = open?.sessionId;
  const visitable = openRow !== undefined && openRow.state !== "unavailable";
  const settledAt =
    openRow !== undefined && "settledAt" in openRow
      ? openRow.settledAt
      : undefined;
  const visit = inbox.visit;
  useEffect(() => {
    if (
      !seeing ||
      !visitable ||
      visitedAgent === undefined ||
      visitedSession === undefined
    )
      return;
    void visit(visitedAgent, visitedSession).catch((cause: unknown) => {
      console.error("Grove chat widget could not record its visit", cause);
    });
  }, [seeing, visitable, settledAt, visitedAgent, visitedSession, visit]);
  useFloatingStatus({
    connection,
    enabled: floating,
    status: {
      // The conversation's Agent, else the default one, so the host can draw it
      // while setup leaves no conversation open.
      agentId: headAgent?.agentId,
      activity:
        openState === "running"
          ? "thinking"
          : openState === "needs_you"
            ? "speaking"
            : "idle",
      // Grove's own durable unseen model: a turn that settled, as a reply or a
      // failure, after the last visit. Nothing is unread until the row is known.
      unread: openUnseen,
      canOpenGrove,
      canStart: agent !== undefined && canWrite && !creating && !starting,
    },
    onOpenInGrove: () => {
      openInGrove(open === null ? [] : conversationParams(open));
    },
    onNewConversation: () => {
      void startConversation("person");
    },
  });
  const onForked = useCallback(
    (sessionId: string) => {
      if (!open || !view) return;
      view.select({ agentId: open.agentId, sessionId });
      inbox.refresh();
    },
    [inbox.refresh, open, view],
  );
  // No Agent can reply without a model, so this step comes before any
  // conversation, including one opened before the host published the fact.
  const connectModel =
    modelsMissing && connection !== null && agent !== undefined && canWrite;

  const greeting = (
    <ChatGillGreeting
      agent={headAgent}
      onPrompt={(text) => {
        setSetupPrompt({
          requestId: correlationKey(),
          text,
          send: true,
          target: firstTarget,
        });
      }}
      disabled={setupPrompt !== null}
    />
  );
  const greetingWhileOpening =
    ready &&
    agent !== undefined &&
    canWrite &&
    (startingFirst ||
      (firstTarget !== null &&
        open?.agentId === firstTarget.agentId &&
        open.sessionId === firstTarget.sessionId) ||
      (latest === undefined && attempted.current === null)) &&
    !startFailure &&
    snapshot.error === null &&
    snapshot.state.creating?.cause !== "person" &&
    (snapshot.state.view.kind !== "opening" ||
      snapshot.state.view.cause === "auto");

  let body: React.ReactNode;
  if (open) body = null;
  else if (
    snapshot.error instanceof ConversationCodeUnavailable ||
    startFailure instanceof ConversationCodeUnavailable
  )
    body = (
      <div className="m-auto flex flex-col items-center gap-sm">
        <p>Chat couldn't load.</p>
        <ReloadChat />
      </div>
    );
  else if (!connection || directory.isPending || pending !== null || creating)
    body = (
      <HeadLoading
        agent={agent}
        message={connection ? "Getting ready…" : "Connecting…"}
      />
    );
  else if (agents.length === 0 && canManage)
    // The Hub offers an owner their starter Agent while it reads the
    // directory, so an empty directory here means the starter was refused.
    body = (
      <div className="m-auto flex max-w-[24rem] flex-col items-center gap-sm px-md text-center">
        <p className="text-sm font-semibold">Shiitake isn’t ready yet</p>
        <p className="text-sm text-dim">
          Your first Agent couldn’t be set up. Try again, or check your Team’s
          credit.
        </p>
        <div className="flex flex-wrap justify-center gap-sm">
          <Button
            loading={directory.isFetching}
            size="sm"
            onClick={() => {
              void directory.refetch();
            }}
          >
            Try again
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void connection.ui.openTeamBilling().catch((cause: unknown) => {
                console.error(
                  "Grove chat widget could not open billing",
                  cause,
                );
              });
            }}
          >
            Open billing
          </Button>
        </div>
      </div>
    );
  else if (agent === undefined || !canWrite)
    body = (
      <div className="m-auto flex max-w-[24rem] flex-col items-center gap-sm px-md text-center">
        <p className="text-sm text-dim">
          Allow Grove to chat with your Agent here.
        </p>
        <Button
          size="sm"
          onClick={() => {
            void connection.ui
              .requestAppPermissions({ agents: groveAgentAccess })
              .catch((cause: unknown) => {
                console.error(
                  "Grove chat widget permission request failed",
                  cause,
                );
              });
          }}
        >
          Allow Agent access
        </Button>
      </div>
    );
  else
    body = (
      <div className="m-auto flex flex-col items-center gap-sm">
        <p className="text-sm text-dim">
          {startFailure
            ? "The conversation could not be started."
            : "No conversation is open."}
        </p>
        <Button
          variant="outline"
          onClick={() => {
            void startConversation("person");
          }}
        >
          Start a conversation
        </Button>
      </div>
    );

  return (
    <main
      className="chat-gill @container/grove relative flex h-dvh min-h-0 flex-col bg-base-100 font-sans text-base-content"
      data-chat-gill
    >
      {floating ? null : (
        <header className="flex flex-none items-center gap-sm border-b border-base-300 px-md py-xs">
          {headAgent === undefined ? null : (
            <AgentHead
              avatar={headAgent.avatar}
              name={agentLabel(headAgent)}
              size={20}
            />
          )}
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {headAgent === undefined ? "Grove" : agentLabel(headAgent)}
          </span>
          <Button
            disabled={!canOpenGrove}
            size="xs"
            variant="ghost"
            onClick={() => {
              openInGrove(open === null ? [] : conversationParams(open));
            }}
          >
            Open in Grove
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <IconButton
                  aria-label="Conversation options"
                  icon={<Ellipsis />}
                  size="sm"
                />
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={
                  agent === undefined || !canWrite || creating || starting
                }
                onSelect={() => {
                  void startConversation("person");
                }}
              >
                New conversation
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
      )}
      <section
        aria-label="Conversation"
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        {queuedComputer === undefined ? null : (
          // A place in line, never a failure: one short row, no toast.
          <Status
            className="min-h-8 min-w-0 flex-none px-md"
            label={computerQueueNotice(queuedComputer.position)}
            motion="pulse"
            role="status"
            size="compact"
            tone="info"
          />
        )}
        {open !== null &&
        (snapshot.error instanceof ConversationCodeUnavailable ||
          startFailure instanceof ConversationCodeUnavailable) ? (
          <ReloadChat />
        ) : null}
        {connectModel ? (
          <ChatGillConnectModel agent={headAgent} connection={connection} />
        ) : open === null && greetingWhileOpening ? (
          greeting
        ) : starting ? (
          <StartingConversation
            agent={headAgent}
            draft={startDraft.draft}
            onDraft={startDraft.change}
          />
        ) : open ? (
          <Conversation
            key={`${open.agentId}:${open.sessionId}`}
            commands={commands}
            composeDraft={
              (setupPrompt !== null && setupPrompt.target !== null
                ? draftFor({ ...setupPrompt, target: setupPrompt.target }, open)
                : null) ??
              draftFor(composeDraft, open) ??
              draftFor(handedOver, open)
            }
            connection={connection}
            empty={<ChatGillEmpty agent={headAgent} />}
            loading={greetingWhileOpening ? greeting : undefined}
            label="Chat"
            loadingAgent={headAgent}
            agentName={headAgent?.name}
            models={appContext?.setup?.models}
            onForked={onForked}
            onOpen={(target) => {
              openInGrove(target.params);
            }}
            onPrefilled={() => {
              setSetupPrompt(null);
              setComposeDraft(null);
              settleHandoff();
            }}
            open={open}
            opening={locked}
            renderConversation={services.renderConversation}
          />
        ) : (
          body
        )}
      </section>
      {credit === undefined ? null : (
        <p
          className="flex-none px-md pb-sm text-center text-xs text-dim"
          data-chat-gill-footer
        >
          Credit: <strong className="font-semibold">{credit}</strong>
          {" · "}
          {openFunding === undefined ? (
            "Start Pro"
          ) : (
            <Button
              className="align-baseline"
              size="xs"
              variant="link"
              onClick={openFunding}
            >
              Start Pro
            </Button>
          )}
        </p>
      )}
    </main>
  );
}

/** The Agent the open conversation belongs to. */
function headAgentOf(
  open: Readonly<{ agentId: string }> | null,
  agents: readonly AppAgent[],
): AppAgent | undefined {
  return open === null
    ? undefined
    : agents.find((item) => item.agentId === open.agentId);
}

/** Whether the browser tab is showing, so a reply in a background tab is not seen. */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(
    () => document.visibilityState === "visible",
  );
  useEffect(() => {
    const onChange = () => {
      setVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
    };
  }, []);
  return visible;
}
