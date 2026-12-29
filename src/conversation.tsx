import type { ChatOpening } from "./report-chat-activity.js";
import type { AgentModelList } from "@fungi.computer/shiitake/model-list";
import type { ModelPreference } from "@fungi.computer/session-wire/model-preference";
import type { StartDeadlines } from "./deadline.js";
import { openAppAgent, type AppAgent } from "@fungi.computer/agar/agents";
import type {
  AgentAccessOperation,
  AppRoot,
  SetupState,
} from "@fungi.computer/agar";
import type { RowV1 } from "@fungi.computer/gills";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import type { ParakeetCommandRuntime } from "@fungi.computer/parakeet/headless";
import type { createSessionClient } from "@fungi.computer/session-wire";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { HeadLoading } from "./head-loading.js";
import { loadConversationCode } from "@fungi.computer/parakeet/conversation-view";
import { lazyGroveModule, ModuleLoadBoundary } from "./lost-module.js";
import type {
  InboxClient,
  OpenConversation,
} from "@fungi.computer/parakeet/conversation-opening";

const ParakeetConversation = lazyGroveModule(async () => {
  const module = await import("./parakeet-conversation.js");
  return module.ParakeetConversation;
});

const ConversationCommands = lazyGroveModule(async () => {
  const module = await import("./conversation-commands.js");
  return module.ConversationCommands;
});

export type InboxServices = Readonly<{
  openAgent: typeof openAppAgent;
  createClient: (
    options: Parameters<typeof createSessionClient>[0],
  ) => InboxClient | Promise<InboxClient>;
  /** Open a conversation with the first Agent when there is nothing to pick up. */
  autoOpen?: boolean;
  /** How long each step of starting a conversation may wait; absent, the defaults. */
  deadlines?: Partial<StartDeadlines>;
  renderConversation?: (
    open: OpenConversation,
    composeDraft: Readonly<{
      requestId: string;
      text: string;
    }> | null,
    onOpen: (target: NonNullable<RowV1["open"]>) => void,
  ) => React.ReactNode;
}>;

export const defaultServices: InboxServices = {
  openAgent: openAppAgent,
  createClient: async (options) => {
    const createClient = await loadConversationCode(async () => {
      const module = await import("./session-client.js");
      return module.createSessionClient;
    });
    return createClient(options);
  },
  autoOpen: true,
};

/** The Agent operations Grove asks for so it can list Agents and chat with them. */
export const groveAgentAccess: readonly AgentAccessOperation[] = [
  "agent.list",
  "agent.manage",
  "agent.read",
  "agent.send",
];

export const sessionCreateRequests = defineIdFamily({
  family: "grove-session-create-request",
  version: 1,
  kinds: { request: { prefix: "request" } },
});

export async function withAgentClient<T>(
  app: AppRoot,
  agentId: string,
  services: InboxServices,
  work: (client: InboxClient) => Promise<T>,
): Promise<T> {
  // The host connection can overlap the first-Session claim without waiting
  // for client code. It is also owned here if that later download fails.
  const transport = await services.openAgent(app.capabilities, { agentId });
  let client: InboxClient | undefined;
  try {
    const { eventSourceFor } = await loadConversationCode(
      () => import("@fungi.computer/parakeet/conversation-opening"),
    );
    client = await services.createClient({
      baseUrl: transport.baseUrl,
      eventSource: eventSourceFor(transport.fetch),
      fetch: transport.fetch,
    });
    return await work(client);
  } finally {
    // Closing a remote Agent capability can remain pending while its host
    // finishes cancelling a request. Do not keep the user's completed action
    // (notably creating a Session) in a loading state for transport cleanup.
    void Promise.allSettled([client?.close(), transport.close()]);
  }
}

/** One open Session in Grove's Parakeet runtime; the widget reuses it. */
export function Conversation({
  open,
  renderConversation,
  connection,
  commands,
  composeDraft,
  onPrefilled,
  onReady,
  onForked,
  onOpen,
  models,
  autoFocus,
  focusRequest,
  opening = false,
  label = "Conversation",
  loadingAgent,
  loading,
  agentName,
  reportsActivity,
}: {
  connection: AppRoot | null;
  /** Whether the host has a model connected, when it says. */
  models?: SetupState | undefined;
  /**
   * Another conversation is opening. This one stays in view with its draft, but
   * cannot be typed into: a message sent now would land in a Session the
   * person is about to leave.
   */
  opening?: boolean | undefined;
  /** Focus the composer on open (the main pane, not a beside conversation). */
  autoFocus?: boolean | undefined;
  /** A new value moves the caret into the composer again, even when open. */
  focusRequest?: string | undefined;
  commands: ParakeetCommandRuntime;
  open: OpenConversation;
  renderConversation?: InboxServices["renderConversation"];
  composeDraft: Readonly<{
    requestId: string;
    text: string;
  }> | null;
  onPrefilled: () => void;
  /** The draft has loaded and the destination composer can be shown. */
  onReady?: (() => void) | undefined;
  onForked: (sessionId: string) => void;
  onOpen: (target: NonNullable<RowV1["open"]>) => void;
  label?: string;
  /** The Agent whose head the loading state draws, when the host knows it; absent, the mascot. */
  loadingAgent?: AppAgent | undefined;
  loading?: React.ReactNode;
  /** The Agent's live name, shown in the composer as "Message <name>…". */
  agentName?: string | undefined;
  /** Set on the main pane only: beside and background chats never report. */
  reportsActivity?: ChatOpening | undefined;
}): React.JSX.Element {
  const session = open.session;
  const [modelState, setModelState] = useState<{
    session: typeof session;
    model: ModelPreference | null | undefined;
  } | null>(null);
  const onEffectiveModel = useCallback(
    (model: ModelPreference | null | undefined) => {
      setModelState({ session, model });
    },
    [session],
  );
  const effectiveModel =
    modelState?.session === session ? modelState.model : undefined;
  const readDefaultModel = useCallback(
    () => session.modelPreference.read({ effective: true }),
    [session],
  );
  const [offered, setOffered] = useState<AgentModelList>();
  const chooseModel = useCallback(
    async (model: ModelPreference) => {
      await session.modelPreference.set(model);
      onEffectiveModel(model);
    },
    [session, onEffectiveModel],
  );
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    pane.current?.toggleAttribute("inert", opening);
  }, [opening]);
  return (
    <section
      ref={pane}
      className="inbox-conversation flex min-h-0 min-w-0 flex-1 flex-col"
      data-inbox-conversation
      data-grove-session-id={open.sessionId}
      aria-busy={opening}
      aria-label={label}
    >
      <ModuleLoadBoundary label="Chat commands">
        <Suspense fallback={null}>
          <ConversationCommands
            connection={connection}
            agentId={open.agentId}
            session={session}
            commands={commands}
            onForked={onForked}
            onEffectiveModel={onEffectiveModel}
            onModels={setOffered}
            // Only the Hub leaves its models unsaid, and only it has Billing.
            billing={models === "unknown"}
            readModels={renderConversation === undefined}
          />
        </Suspense>
      </ModuleLoadBoundary>
      {renderConversation ? (
        renderConversation(open, composeDraft, onOpen)
      ) : (
        <Suspense fallback={loading ?? <HeadLoading agent={loadingAgent} />}>
          <ParakeetConversation
            session={session}
            readDefaultModel={readDefaultModel}
            effectiveModel={effectiveModel}
            offeredModels={offered}
            chooseModel={chooseModel}
            draftIdentity={{ agentId: open.agentId, sessionId: open.sessionId }}
            connection={connection}
            commands={commands}
            prefill={composeDraft}
            onPrefilled={onPrefilled}
            onReady={onReady}
            onOpen={onOpen}
            models={models}
            autoFocus={autoFocus}
            focusRequest={focusRequest}
            loading={loading}
            agentName={agentName}
            reportsActivity={reportsActivity}
          />
        </Suspense>
      )}
    </section>
  );
}
