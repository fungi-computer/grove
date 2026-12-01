import { openAppAgent, type AppAgent } from "@fungi.computer/agar/agents";
import type {
  AgentAccessOperation,
  AppRoot,
  SetupState,
} from "@fungi.computer/agar";
import { readAgentModels } from "./agent-models.js";
import type { AgentModelList } from "@fungi.computer/shiitake/model-list";
import type { RowV1 } from "@fungi.computer/gills";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import {
  sessionModelCommandDefinitions,
  sessionCommandDefinitions,
  type ParakeetCommandRuntime,
} from "@fungi.computer/parakeet/headless";
import { createShiitakeClient } from "@fungi.computer/shiitake/client";
import { Suspense, useEffect, useRef, useState } from "react";
import { HeadLoading } from "./head-loading.js";
import { lazyGroveModule } from "./lost-module.js";
import {
  eventSourceFor,
  type InboxClient,
  type OpenConversation,
} from "@fungi.computer/parakeet/conversation-opening";

const ParakeetConversation = lazyGroveModule(async () => {
  const module = await import("./parakeet-conversation.js");
  return module.ParakeetConversation;
});

/** Prepare the conversation UI while the selected Agent's data is loading. */
export const preloadConversation = ParakeetConversation.preload;

export type InboxServices = Readonly<{
  openAgent: typeof openAppAgent;
  createClient: (
    options: Parameters<typeof createShiitakeClient>[0],
  ) => InboxClient;
  /** Open a conversation with the first Agent when there is nothing to pick up. */
  autoOpen?: boolean;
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
  createClient: createShiitakeClient,
  autoOpen: true,
};

/** Grove asks its host for these; the host bounds and grants them. */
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
  const transport = await services.openAgent(app.capabilities, { agentId });
  const client = services.createClient({
    baseUrl: transport.baseUrl,
    eventSource: eventSourceFor(transport.fetch),
    fetch: transport.fetch,
  });
  try {
    return await work(client);
  } finally {
    // Closing a remote Agent capability can remain pending while its host
    // finishes cancelling a request. Do not keep the user's completed action
    // (notably creating a Session) in a loading state for transport cleanup.
    void Promise.allSettled([client.close(), transport.close()]);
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
  onForked,
  onOpen,
  models,
  autoFocus,
  empty,
  opening = false,
  label = "Conversation",
  loadingAgent,
  agentName,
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
  /** What an empty conversation shows; absent, Parakeet's quiet prompt. */
  empty?: React.ReactNode;
  commands: ParakeetCommandRuntime;
  open: OpenConversation;
  renderConversation?: InboxServices["renderConversation"];
  composeDraft: Readonly<{
    requestId: string;
    text: string;
  }> | null;
  onPrefilled: () => void;
  onForked: (sessionId: string) => void;
  onOpen: (target: NonNullable<RowV1["open"]>) => void;
  label?: string;
  /** The Agent whose head the loading state draws, when the host knows it; absent, the mascot. */
  loadingAgent?: AppAgent | undefined;
  /** The Agent's live name, shown in the composer as "Message <name>…". */
  agentName?: string | undefined;
}): React.JSX.Element {
  const session = open.session;
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    pane.current?.toggleAttribute("inert", opening);
  }, [opening]);
  const [modelCatalog, setModelCatalog] = useState<
    | { kind: "loading" }
    | { kind: "unavailable" }
    | { kind: "ready"; models: AgentModelList }
  >({ kind: "loading" });
  useEffect(() => {
    if (!connection || renderConversation) return;
    const controller = new AbortController();
    setModelCatalog({ kind: "loading" });
    void readAgentModels(
      connection.capabilities,
      open.agentId,
      controller.signal,
    ).then(
      (models) => {
        if (!controller.signal.aborted)
          setModelCatalog({ kind: "ready", models });
      },
      () => {
        if (!controller.signal.aborted)
          setModelCatalog({ kind: "unavailable" });
      },
    );
    return () => {
      controller.abort();
    };
  }, [connection, open.agentId, renderConversation]);
  useEffect(() => {
    // One source owns the Session namespace. The model key, Settings and
    // /model all invoke the same command and Shiitake preference owner.
    const lease = commands.contribute({
      sourceId: "grove-session",
      namespace: "session",
      commands: [
        ...sessionCommandDefinitions(session, {
          sourceId: "grove-session",
          namespace: "session",
          sessionResumeAvailable: false,
          forkAvailable: true,
          onForked,
        }),
        ...(renderConversation
          ? []
          : sessionModelCommandDefinitions(session, {
              sourceId: "grove-session",
              namespace: "session",
              models: modelCatalog.kind === "ready" ? modelCatalog.models : [],
              refreshModels: (signal) => {
                if (!connection)
                  return Promise.reject(
                    new Error("Agent connection is unavailable"),
                  );
                return readAgentModels(
                  connection.capabilities,
                  open.agentId,
                  signal,
                );
              },
              availability: () =>
                modelCatalog.kind === "ready" && modelCatalog.models.length > 0
                  ? { status: "available" }
                  : {
                      status: "unavailable",
                      reason:
                        modelCatalog.kind === "loading"
                          ? "Loading this Agent's models"
                          : modelCatalog.kind === "ready"
                            ? "This Agent has no available models"
                            : "This Agent's model catalog is unavailable",
                    },
            })),
      ],
    });
    return () => {
      lease.dispose();
    };
  }, [
    commands,
    session,
    onForked,
    renderConversation,
    modelCatalog,
    connection,
    open.agentId,
  ]);
  return (
    <section
      ref={pane}
      className="inbox-conversation min-h-0 min-w-0 flex-1"
      data-inbox-conversation
      aria-busy={opening}
      aria-label={label}
    >
      {renderConversation ? (
        renderConversation(open, composeDraft, onOpen)
      ) : (
        <Suspense
          fallback={
            <HeadLoading agent={loadingAgent} message="Opening conversation…" />
          }
        >
          <ParakeetConversation
            session={session}
            draftIdentity={{ agentId: open.agentId, sessionId: open.sessionId }}
            connection={connection}
            commands={commands}
            prefill={composeDraft}
            onPrefilled={onPrefilled}
            onOpen={onOpen}
            models={models}
            autoFocus={autoFocus}
            empty={empty}
            agentName={agentName}
          />
        </Suspense>
      )}
    </section>
  );
}
