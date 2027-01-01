import { statusText } from "@fungi.computer/agar";
import { IssueBoard } from "./issues-board.js";
import { issueIndexRead } from "@fungi.computer/agar/issues";
import { ConversationCodeUnavailable } from "@fungi.computer/parakeet/conversation-view";
import {
  conversationFailureMessage,
  conversationStartFailure,
  ReloadChat,
} from "./conversation-failure.js";
import { useAppHeaderRef } from "@fungi.computer/caps/components/app-header";
import { failureMessage } from "@fungi.computer/agar/errors";
import {
  AppFailureCodec,
  homeInstructionsFailure,
} from "@fungi.computer/agar/failure";
import { AppError } from "@fungi.computer/agar";
import type { LaterMemberInboxSession } from "@fungi.computer/agar/inbox";
import { Alert } from "@fungi.computer/caps/components/alert";
import { CardTitle } from "@fungi.computer/caps/components/card";
import { billingAction, openBilling, usageNotice } from "./admission-link.js";
import { AgentRail, connectModelFirst } from "./agent-rail.js";
import { TeamNotices } from "./team-notices.js";
import { NavigationRails, useNavigationDesktop } from "./navigation-rails.js";
import { CreateAgentDialog } from "./create-agent-dialog.js";
import { CreateSessionDialog } from "./create-session-dialog.js";
import { RouterProvider } from "@tanstack/react-router";
import {
  createInboxRouter,
  InboxRouteContent,
  shownSelection,
  useInboxNavigation,
  type InboxRouter,
} from "./navigation.js";
import {
  agentLabel,
  buildInboxView,
  converses,
  defaultAgent,
  listedInboxRows,
  mostRecentRow,
  type InboxOpenSessionState,
} from "./inbox-model.js";
import {
  agentManage,
  agentAvatar,
  agentList,
  agentRename,
  agentSessionWrite,
  agentStop,
  type AppAgent,
  type AppAgentArchiveResult,
  type AppAgentCreateInput,
} from "@fungi.computer/agar/agents";
import {
  ArchiveAgentControl,
  archiveRefusals,
  type ArchivedAgentsRead,
} from "./archive-agent-control.js";
import { EditAgentControl } from "./edit-agent-control.js";
import { AllowAppToolsControl } from "./allow-app-tools-control.js";
import type { FullAccessState } from "@fungi.computer/approvals";
import { AgentFullAccessControl } from "./agent-full-access-control.js";
import {
  AgentExtensionsControl,
  type ExtensionChange,
} from "./agent-extensions-control.js";
import type {
  AgentAccessOperation,
  AppPermissionRequest,
  AppRoot,
  AppStatusItem,
} from "@fungi.computer/agar";
import { useGroveCommands } from "./grove-commands.js";
import { stopAgentTree } from "./stop-all.js";
import { createWhistle } from "@fungi.computer/whistle";
import type { RowV1 } from "@fungi.computer/gills";
import { correlationKey } from "@fungi.computer/cairn";
import { type AgentHeadActivity } from "@fungi.computer/parakeet";
import {
  sessionQueryOptions,
  sessionViewState,
} from "@fungi.computer/parakeet/headless";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useAppContext, useWindowStatus } from "@fungi.computer/agar/react";
import { queryKeys } from "@fungi.computer/agar/query";
import { appStorage } from "@fungi.computer/agar/storage";
import { firstSessionRequestId } from "./first-session.js";
import { defaultStartDeadlines, withDeadline } from "./deadline.js";
import { useSavedChat } from "./saved-chat.js";
import type { ChatOpening } from "./report-chat-activity.js";
import type { ConversationTarget } from "@fungi.computer/parakeet/conversation-view";
import {
  agentTurns,
  useArchivedAgents,
  useInboxData,
  useAgentComputer,
  useAgentInstructions,
  useAgentExtensions,
  useAgentFullAccess,
  useAgentToolPolicy,
} from "./queries.js";
import {
  AgentInstructionsControl,
  type InstructionsSave,
} from "./agent-instructions-control.js";
import type { Avatar } from "@fungi.computer/sprite/avatar";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@fungi.computer/caps/components/button";
import { ResizeHandle } from "@fungi.computer/caps/components/resize-handle";
import { usePointerDrag } from "@fungi.computer/maosaico";
import {
  clampListWidth,
  listWidthBounds,
  chooseAgent,
  useGroveLayout,
} from "./grove-layout.js";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  MessageSquarePlus,
  PanelLeftOpen,
  Plus,
  ShieldCheck,
  SquarePen,
  X,
} from "lucide-react";
import { ScrollArea } from "@fungi.computer/caps/components/scroll-area";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { PaneLoading, RowsSkeleton } from "./pane-loading.js";
import {
  StartingConversation,
  draftFor,
  sameTarget,
  handOffCreated,
  useStartHandoff,
  useStartingDraft,
  type TargetedDraft,
} from "./starting-conversation.js";
import { useDraftMirror } from "./draft-mirror-provider.js";
import { lazyGroveModule } from "./lost-module.js";
import { ModelSetup } from "./model-setup.js";
import { InboxList } from "./inbox-list.js";
import {
  unlistedMessage,
  useAwaitingApprovalSessions,
} from "./approval-awaiting.js";
import {
  showConversationNotice,
  showConversationToast,
} from "./conversation-toast.js";
import type { WebsiteInboxRow } from "./website-conversations.js";
import { useWebsiteInbox } from "./website-inbox.js";
import {
  createConversationView,
  initialViewState,
  loadConversationCode,
  openingTarget,
  paneLocked,
  shownConversation,
  type ConversationViewSnapshot,
} from "@fungi.computer/parakeet/conversation-view";
import {
  createConversationOpeningOwner,
  type OpenConversation,
} from "@fungi.computer/parakeet/conversation-opening";
import {
  defaultServices,
  groveAgentAccess,
  sessionCreateRequests,
  withAgentClient,
  Conversation,
  type InboxServices,
} from "./conversation.js";
import {
  failureNotice,
  messageNotice,
  type NoticeInput,
} from "@fungi.computer/agar/notices";
const WebsiteConversation = lazyGroveModule(async () => {
  const module = await import("./website-conversation.js");
  return module.WebsiteConversation;
});

function requestAccess(
  ui: AppRoot["ui"] | undefined,
  request: AppPermissionRequest,
) {
  if (!ui) return;
  void ui
    .requestAppPermissions(request)
    .then(
      (outcome) => {
        if (outcome === "declined")
          return ui.notify(
            messageNotice(
              "Access was declined. Grove’s permissions are unchanged.",
              "warning",
              { reach: "desktop" },
            ),
          );
        return undefined;
      },
      (cause: unknown) =>
        ui.notify(
          failureNotice("Grove could not request access", cause, {
            reach: "desktop",
          }),
        ),
    )
    .catch((cause: unknown) => {
      console.error("Grove permission notice failed", cause);
    });
}

const conversationAccess: readonly AgentAccessOperation[] = [
  "agent.read",
  "agent.send",
  "agent.manage",
];

export type InboxProps = {
  connection: AppRoot | null;
  services?: InboxServices;
};

const emptyViewSnapshot: ConversationViewSnapshot = {
  state: initialViewState,
  error: null,
};
const subscribeNothing = (): (() => void) => () => undefined;

const chatKey = (agentId: string, sessionId: string) =>
  `${agentId}\n${sessionId}`;

export function InboxApp(props: InboxProps): React.JSX.Element {
  useAppContext(props.connection);
  // A Computer changes query scope, not the conversation being typed into.
  return <RoutedInbox key={props.connection?.identity.surfaceId} {...props} />;
}

/** What a host's refusal to change an Agent's extensions means, in plain words. */
function extensionRefusal(
  kind: "attach" | "detach",
  label: string,
  error: "not_found" | "not_granted" | "not_extension",
): string {
  const action = `Couldn't ${kind} ${label}`;
  if (error === "not_extension")
    return `${action}: it isn't an enabled App that adds to an Agent anymore.`;
  if (error === "not_granted")
    return `${action}: only the owner can change an Agent's extensions.`;
  return `${action}: this Agent no longer exists.`;
}

function RoutedInbox(props: InboxProps): React.JSX.Element {
  const router = useMemo(createInboxRouter, [props.connection]);
  return (
    <InboxRouteContent value={<ConnectedInbox {...props} router={router} />}>
      <RouterProvider router={router} />
    </InboxRouteContent>
  );
}

function ConnectedInbox({
  router,
  connection,
  services = defaultServices,
}: InboxProps & { router: InboxRouter }): React.JSX.Element {
  const {
    agentFilterId,
    setFilter: setAgentFilterId,
    selection,
    open: navigateSession,
  } = useInboxNavigation(router, connection?.window.navigation);
  const headerRef = useAppHeaderRef();
  const queryClient = useQueryClient();
  // A failed code download stays failed in this document's module cache.
  const [reloadRequired, setReloadRequired] = useState(false);
  const toastUiRef = useRef(connection?.ui ?? null);
  toastUiRef.current = connection?.ui ?? null;
  const reportOpeningFailure = useCallback(
    (message: string | ConversationCodeUnavailable | null) => {
      if (message === null) return;
      if (message instanceof ConversationCodeUnavailable)
        setReloadRequired(true);
      showConversationToast(toastUiRef.current, {
        variant: "error",
        message: conversationFailureMessage(message),
      });
    },
    [],
  );
  const websites = useWebsiteInbox(connection, services, reportOpeningFailure);
  // One owner decides which conversation is in view and opens it; Grove
  // dispatches intents and reads its snapshot (Parakeet's conversation-view).
  const conversationView = useMemo(
    () =>
      connection === null
        ? null
        : createConversationView({
            connection,
            queryClient,
            services,
            navigate: (target) =>
              target === null
                ? router.navigate({ to: "/", search: true, replace: true })
                : navigateSession(target.agentId, target.sessionId),
            shownRoute: () => shownSelection(router),
          }),
    [connection, navigateSession, queryClient, router, services],
  );
  const viewSnapshot = useSyncExternalStore(
    conversationView?.subscribe ?? subscribeNothing,
    conversationView?.snapshot ?? (() => emptyViewSnapshot),
  );
  const {
    agents,
    directory,
    inbox,
    computerChoices,
    createAgent: createAgentMutation,
    renameAgent: renameAgentMutation,
    setAgentAvatar: setAgentAvatarMutation,
    archiveAgent: archiveAgentMutation,
    restoreAgent: restoreAgentMutation,
  } = useInboxData(connection);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const archivedAgents = useArchivedAgents(connection, archivedOpen);
  const directoryLoading =
    directory.isPending && (connection?.capabilities.has(agentList) ?? true);
  const error = directory.error?.message ?? null;
  const creatingAgent = createAgentMutation.isPending;
  const deadlines = { ...defaultStartDeadlines, ...services.deadlines };
  const startMutation = useMutation({
    mutationFn: (intent: { agentId: string; requestId: string }) => {
      if (!connection) throw new Error("No App connection");
      return withDeadline(
        withAgentClient(connection, intent.agentId, services, (client) =>
          client.createSession(intent.requestId),
        ),
        deadlines.sessionMs,
        "Creating the conversation",
      );
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (target: { agentId: string; sessionId: string }) => {
      if (!connection) throw new Error("No App connection");
      return withAgentClient(connection, target.agentId, services, (client) =>
        client.deleteSession(target.sessionId),
      );
    },
    onError: (cause) => {
      if (!connection) return;
      showConversationToast(connection.ui, {
        variant: "error",
        message: failureMessage("The conversation could not be deleted", cause),
      });
    },
    onSuccess: (_deleted, target) => {
      if (
        selection?.agentId === target.agentId &&
        selection.sessionId === target.sessionId
      ) {
        conversationView?.leave(true);
      }
      inbox.refresh();
    },
  });
  const startingAgentId = startMutation.isPending
    ? startMutation.variables.agentId
    : null;
  const pendingSelection = openingTarget(viewSnapshot.state);
  const [composeDraft, setComposeDraft] = useState<TargetedDraft | null>(null);
  // What is typed into a conversation whose Session is still being created.
  const startDraft = useStartingDraft();
  const { read: readStartDraft, clear: clearStartDraft } = startDraft;
  const pendingCompose = useRef(composeDraft);
  pendingCompose.current = composeDraft;
  useEffect(
    () =>
      connection?.window.onRecoverUnsavedText(() => {
        const text = readStartDraft();
        const pending = pendingCompose.current;
        return [
          ...(text === "" ? [] : [{ title: "Unsent message", text }]),
          ...(pending === null || pending.text === "" || pending.text === text
            ? []
            : [{ title: "Unsent message", text: pending.text }]),
        ];
      }),
    [connection, readStartDraft],
  );
  const mirror = useDraftMirror();
  // Neither has a conversation to be saved under yet.
  useEffect(
    () =>
      mirror?.hold(
        () =>
          readStartDraft() !== "" ||
          (pendingCompose.current?.text ?? "") !== "",
      ),
    [mirror, readStartDraft],
  );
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
  // The shown pane takes no input while another conversation opens or a
  // person's new Session is being created.
  const locked = paneLocked(viewSnapshot.state);
  // A person's new conversation shows at once, empty, and stays until the
  // created one is open; what was typed moves into its composer then.
  const {
    showStarting: starting,
    startingItself,
    awaitingComposer,
    begin: beginHandoff,
    handedOver,
    settle: settleHandoff,
  } = useStartHandoff({
    state: viewSnapshot.state,
    error: viewSnapshot.error,
    draft: startDraft,
    onFailed: returnStartDraft,
  });
  const startingRef = useRef(false);
  startingRef.current = starting;
  // While another conversation opens, the one being left stays the open one
  // for the list and header; the pane itself waits for the new one.
  const openConversation = shownConversation(viewSnapshot.state);
  const [websitesOnly, setWebsitesOnly] = useState(false);
  // The Team issue board takes the conversation pane until a conversation,
  // an Agent or All is chosen; it is offered only to a member who may read it.
  const canReadIssues = connection?.capabilities.has(issueIndexRead) ?? false;
  const [issuesOpen, setIssuesOpen] = useState(false);
  const issuesShown = issuesOpen && canReadIssues && connection !== null;
  const selectedAgentId = openConversation?.agentId ?? null;
  const selectedSessionId = openConversation?.sessionId ?? null;
  const [creation, setCreation] = useState<"agent" | "session" | null>(null);
  const dialogReturnFocus = useRef<HTMLElement | null>(null);
  // The host replaces the connection's capability grants in place and disposes
  // the old handles, so the storage stub is taken again whenever they change.
  const capabilityVersion = useSyncExternalStore(
    (notify) => connection?.capabilities.subscribe(notify) ?? (() => undefined),
    () => connection?.capabilities.version ?? 0,
  );
  const memberStorage = useMemo(
    () =>
      capabilityVersion >= 0 && connection?.capabilities.has(appStorage)
        ? connection.capabilities.require(appStorage)
        : undefined,
    [connection, capabilityVersion],
  );
  const [layout, setLayout, layoutReady] = useGroveLayout(memberStorage);
  const [savedChat, saveChat] = useSavedChat(
    memberStorage,
    connection !== null,
    deadlines.claimMs,
  );
  // The chat Grove opened unasked and the person has not used: not theirs yet.
  const unasked = useRef<string | null>(null);
  const { agentRailOpen, listRailOpen, listWidth } = layout;
  const setAgentRailOpen = (open: (current: boolean) => boolean) => {
    setLayout((current) => ({
      ...current,
      agentRailOpen: open(current.agentRailOpen),
    }));
  };
  const setListRailOpen = (open: (current: boolean) => boolean) => {
    setLayout((current) => ({
      ...current,
      listRailOpen: open(current.listRailOpen),
    }));
  };
  const setListWidth = (width: (current: number) => number) => {
    setLayout((current) => ({
      ...current,
      listWidth: clampListWidth(width(current.listWidth)),
    }));
  };
  // Maosaico's captured-pointer gesture drives the Caps grip; no new splitter.
  const listResize = usePointerDrag({
    begin: () => true,
    move: (dx) => {
      setListWidth((width) => width + dx);
    },
    end: () => undefined,
  });
  const [navOpen, setNavOpen] = useState(false);
  const appRoot = useRef<HTMLElement | null>(null);
  const measuredDesktop = useNavigationDesktop(appRoot);
  const desktop = measuredDesktop ?? true;
  const navigationReturnFocus = useRef<HTMLElement | null>(null);

  const [startAgentId, setStartAgentId] = useState<string | null>(null);
  const agentCreationError = createAgentMutation.error?.message ?? null;
  const createdAgent = createAgentMutation.data;
  const sessionCreateIntent = useRef<Readonly<{
    agentId: string;
    requestId: string;
  }> | null>(null);
  // A failed open is one toast naming its cause, never inline text that
  // reflows the pane. The primary view's failure toasts once per failure; the
  // beside opener toasts its own directly, so neither can hide the other.
  useEffect(() => {
    reportOpeningFailure(viewSnapshot.error);
  }, [reportOpeningFailure, viewSnapshot.error]);
  const appContext = useAppContext(connection);
  const openRequest = appContext?.openRequest ?? null;
  const modelsMissing = appContext?.setup?.models === "missing";
  // The conversation Grove started by itself; its pane shows one loading line
  // until the composer is there.
  const [selfStarted, setSelfStarted] = useState<ConversationTarget | null>(
    null,
  );
  const handledOpenRequestId = useRef<string | null>(null);
  // The route as the router last published it, for a new view to rejoin.
  const routeRef = useRef<{ agentId: string; sessionId: string } | null>(null);
  useEffect(() => {
    if (conversationView === null) return;
    conversationView.observeRoute(routeRef.current);
    return () => {
      sessionCreateIntent.current = null;
      conversationView.close();
    };
  }, [conversationView]);

  // A footer row (a sub-agent) opens beside the selected conversation, with
  // its own opener and command runtime; the route keeps the primary one.
  const [besideConversation, setBesideConversation] =
    useState<OpenConversation | null>(null);
  const besideRuntime = useMemo(() => createWhistle(), []);
  const besideOpener = useMemo(
    () =>
      connection === null
        ? null
        : createConversationOpeningOwner({
            connection,
            queryClient,
            services,
            onPending: () => undefined,
            onConversation: setBesideConversation,
            onError: reportOpeningFailure,
            reportsSelection: false,
          }),
    [connection, queryClient, services, reportOpeningFailure],
  );
  useEffect(
    () =>
      besideOpener === null
        ? undefined
        : () => {
            besideOpener.close();
          },
    [besideOpener],
  );
  const computerId = appContext?.computerId ?? null;
  const boundComputer = useRef(computerId);
  useLayoutEffect(() => {
    if (boundComputer.current === computerId) return;
    boundComputer.current = computerId;
    // The App surface and its composers survive a Computer change. Only the
    // opening owner's host transport belongs to the replaced Computer scope.
    conversationView?.rebind();
    besideOpener?.rebind();
  }, [besideOpener, computerId, conversationView]);

  const openBeside = useCallback(
    (target: NonNullable<RowV1["open"]>) => {
      const param = (key: string) =>
        target.params.find((entry) => entry.key === key)?.value;
      const agentId = param("agent");
      const sessionId = param("session");
      if (agentId === undefined || sessionId === undefined) return;
      besideOpener?.select(agentId, sessionId);
    },
    [besideOpener],
  );

  // A row, a host request or a started conversation is a choice: it opens at
  // once and the route follows it (see conversation-view.ts for the rules).
  const selectSession = useCallback(
    (
      agentId: string,
      sessionId: string,
      fromOpenRequest = false,
      byItself = false,
    ): void => {
      if (conversationView === null) return;
      unasked.current = byItself ? chatKey(agentId, sessionId) : null;
      if (startMutation.isError) startMutation.reset();
      websites.clear();
      setWebsitesOnly(false);
      setIssuesOpen(false);
      conversationView.select(
        { agentId, sessionId },
        fromOpenRequest ? "host" : "person",
      );
    },
    [
      conversationView,
      websites.clear,
      startMutation.isError,
      startMutation.reset,
    ],
  );

  const routeAgentId = selection?.agentId;
  const routeSessionId = selection?.sessionId;
  routeRef.current =
    routeAgentId !== undefined && routeSessionId !== undefined
      ? { agentId: routeAgentId, sessionId: routeSessionId }
      : null;
  useEffect(() => {
    conversationView?.observeRoute(routeRef.current);
  }, [conversationView, routeAgentId, routeSessionId]);

  const onForked = useCallback(
    (sessionId: string): void => {
      if (!openConversation) return;
      selectSession(openConversation.agentId, sessionId);
      // The forked Session is new; reload the owner snapshot so its row
      // appears without waiting for the visibility feed's own delta.
      inbox.refresh();
    },
    [openConversation, selectSession, inbox.refresh],
  );

  useEffect(() => {
    if (!connection || openRequest === null) {
      if (openRequest === null) handledOpenRequestId.current = null;
      return;
    }
    if (openRequest.kind !== "navigate") return;
    if (handledOpenRequestId.current === openRequest.requestId) return;
    const agentId = openRequest.params.find(
      (param) => param.key === "agent",
    )?.value;
    const sessionId = openRequest.params.find(
      (param) => param.key === "session",
    )?.value;
    // Quick chat has its own effect below: its chat may be gone by now.
    if (openRequest.params.some((param) => param.key === "focus")) return;
    if (!agentId || !sessionId) return;
    handledOpenRequestId.current = openRequest.requestId;
    setAgentFilterId(agentId);
    selectSession(agentId, sessionId, true);
  }, [connection, openRequest, selectSession, setAgentFilterId]);

  const createAgent = useCallback(
    async (intent: AppAgentCreateInput): Promise<boolean> => {
      if (
        !connection ||
        creatingAgent ||
        !connection.capabilities.has(agentManage)
      )
        return false;
      try {
        const agent = await createAgentMutation.mutateAsync(intent);
        setAgentFilterId(agent.agentId);
        setStartAgentId(agent.agentId);
        setCreation(null);
        return true;
      } catch {
        // The Query mutation owns the error shown in the dialog footer.
        return false;
      }
    },
    [
      connection,
      creatingAgent,
      createAgentMutation.mutateAsync,
      setAgentFilterId,
    ],
  );

  const conversationShown =
    !!openConversation || websites.selected !== undefined;
  const startConversation = useCallback(
    async (
      agentId: string,
      startCause: "person" | "auto" = "person",
      byItself = false,
    ) => {
      if (
        !connection ||
        !conversationView ||
        startingAgentId !== null ||
        startingRef.current
      )
        return "Conversation creation is unavailable.";
      // Grove's own first conversation never competes with a person's choice.
      const request = conversationView.create(startCause);
      if (!request.accepted || request.ticket === null) return undefined;
      const ticket = request.ticket;
      try {
        // Grove's own first conversation shares one request across frames,
        // so two tabs never make two Sessions.
        const intent =
          sessionCreateIntent.current?.agentId === agentId
            ? sessionCreateIntent.current
            : {
                agentId,
                requestId:
                  startCause === "auto" && memberStorage !== undefined
                    ? await withDeadline(
                        firstSessionRequestId(memberStorage, () =>
                          sessionCreateRequests.request.generate(),
                        ),
                        deadlines.claimMs,
                        "Saving the first conversation",
                      )
                    : sessionCreateRequests.request.generate(),
              };
        // A person may open a creation dialog or choose a conversation while
        // the automatic member claim waits. That ticket no longer owns the UI
        // or a Session mutation once their choice has abandoned it.
        if (conversationView.snapshot().state.creating?.ticket !== ticket)
          return undefined;
        sessionCreateIntent.current = intent;
        // The new conversation is in view now; the dialog has done its part.
        setCreation(null);
        // Grove's own start leaves a list the person opened meanwhile alone.
        if (startCause === "person") setNavOpen(false);
        const sessionId = await startMutation.mutateAsync(intent);
        // The loaded member inbox owns the new row and resumes its feed.
        // A Session another choice has since superseded is simply not shown.
        // The starting pane stays up until this Session is open, and what was
        // typed moves into its composer then.
        unasked.current = byItself ? chatKey(agentId, sessionId) : null;
        const placed = handOffCreated(
          (target) => {
            beginHandoff(target);
            if (startCause === "auto") setSelfStarted(target);
          },
          { agentId, sessionId },
          () => conversationView.created(ticket, { agentId, sessionId }),
        );
        if (placed.accepted) {
          if (startMutation.isError) startMutation.reset();
          websites.clear();
          setWebsitesOnly(false);
          setIssuesOpen(false);
        } else {
          beginHandoff(null);
          if (startCause === "auto") setSelfStarted(null);
        }
        // Session creation can beat this App's visibility feed delta. Reload
        // the owner snapshot without delaying the new conversation opening.
        inbox.refresh();
        setCreation(null);
        if (startCause === "person") setNavOpen(false);
        if (sessionCreateIntent.current === intent)
          sessionCreateIntent.current = null;
        return undefined;
      } catch (cause: unknown) {
        if (conversationView.snapshot().state.creating?.ticket !== ticket) {
          console.warn("Abandoned Grove conversation creation failed", cause);
          // A route change can release the automatic start while its Session
          // is still being made. When nothing else took the pane, the failure
          // is still the person's to hear: they see an empty Grove otherwise.
          const now = conversationView.snapshot().state;
          if (
            startCause === "auto" &&
            now.creating === null &&
            shownConversation(now) === null
          )
            reportOpeningFailure(conversationStartFailure(cause));
          return undefined;
        }
        conversationView.createFailed(request.ticket);
        console.error("Grove conversation creation failed", cause);
        // The person returns to the conversation they were in, with what they
        // typed kept in its composer; the empty state keeps it for Retry.
        const kept = readStartDraft();
        const returnedTo = shownConversation(conversationView.snapshot().state);
        if (returnedTo && kept.trim() !== "") {
          setComposeDraft({
            requestId: correlationKey(),
            text: kept,
            target: returnedTo,
          });
          clearStartDraft();
        }
        // The failure is told once, as a toast naming its cause. The empty
        // state stays the ordinary one, whose start row is the retry.
        reportOpeningFailure(conversationStartFailure(cause));
        return cause instanceof Error
          ? cause.message
          : "Couldn't start the conversation.";
      }
    },
    [
      connection,
      conversationShown,
      reportOpeningFailure,
      conversationView,
      deadlines.claimMs,
      memberStorage,
      startingAgentId,
      startMutation.isError,
      startMutation.mutateAsync,
      startMutation.reset,
      beginHandoff,
      clearStartDraft,
      readStartDraft,
      websites.clear,
      inbox.refresh,
    ],
  );

  useEffect(() => {
    // An empty compose is Quick chat's "take me to a composer", handled below.
    if (!connection || openRequest?.kind !== "compose") return;
    if (openRequest.text === "") return;
    if (handledOpenRequestId.current === openRequest.requestId) return;
    if (!openConversation && directoryLoading) return;
    handledOpenRequestId.current = openRequest.requestId;
    setComposeDraft({
      requestId: openRequest.requestId,
      text: openRequest.text,
    });
    if (!openConversation) {
      const agent = connection.capabilities.has(agentSessionWrite)
        ? defaultAgent(agents)
        : undefined;
      if (agent) void startConversation(agent.agentId);
      else {
        setCreation(agents.some(converses) ? "session" : "agent");
      }
    }
  }, [
    agents,
    connection,
    directoryLoading,
    openConversation,
    openRequest,
    startConversation,
  ]);

  const openWebsite = (row: WebsiteInboxRow) => {
    conversationView?.leave(false);
    setNavOpen(false);
    websites.select(row);
  };
  // A visitor's conversation can also be reached by the host's inbox or a kept
  // route. It is answered in the website view, so it never stays in the plain one.
  const openVisitorRow = websites.rows.find(
    (row) =>
      row.agentId === openConversation?.agentId &&
      row.conversation.sessionId === openConversation.sessionId,
  );
  useEffect(() => {
    if (openVisitorRow !== undefined) openWebsite(openVisitorRow);
  });
  const websiteSessionIds = new Set(
    websites.rows.map((row) => `${row.agentId}:${row.conversation.sessionId}`),
  );
  const sessions = inbox.items
    .filter((row): row is LaterMemberInboxSession => !("kind" in row))
    .filter((row) => !websiteSessionIds.has(`${row.agentId}:${row.sessionId}`));
  // Borrow the conversation's query without starting a second Session watch.
  const openProjection = useQueries({
    queries: (openConversation ? [openConversation.session] : []).map(
      (session) => ({ ...sessionQueryOptions(session), enabled: false }),
    ),
  }).at(0);
  // Opening already seeded this query with the owner's read. Use that baseline
  // before the watch opens so the list reserves the correct initial shelf.
  const openSnapshot = openProjection?.data?.snapshot;
  const openState = useMemo<InboxOpenSessionState | undefined>(
    () =>
      openConversation && openSnapshot
        ? {
            agentId: openConversation.agentId,
            sessionId: openConversation.sessionId,
            state: sessionViewState(openSnapshot),
          }
        : undefined,
    [openConversation, openSnapshot],
  );
  const view = useMemo(
    () =>
      buildInboxView(
        agents,
        websitesOnly && websites.canRead ? [] : sessions,
        agentFilterId,
        openState,
      ),
    [
      agentFilterId,
      agents,
      sessions,
      websitesOnly,
      websites.canRead,
      openState,
    ],
  );
  const agentActivity = useMemo(() => {
    const activity = new Map<string, AgentHeadActivity>();
    for (const row of sessions) {
      if (!("state" in row)) continue;
      if (row.state === "needs_you") activity.set(row.agentId, "speaking");
      else if (row.state === "running" && !activity.has(row.agentId))
        activity.set(row.agentId, "thinking");
    }
    return activity;
  }, [sessions]);
  const agentById = useMemo(
    () => new Map(agents.map((agent) => [agent.agentId, agent])),
    [agents],
  );
  const listViewport = useRef<HTMLDivElement>(null);
  // Session creation can beat the member projection. Record a visit only
  // once that row exists, and again when it settles while open. Visit updates
  // do not change settledAt, so the owner's acknowledgement cannot loop.
  const openRow = sessions.find(
    (session) =>
      session.agentId === selectedAgentId &&
      session.sessionId === selectedSessionId,
  );
  const openRowAvailable =
    openRow !== undefined && openRow.state !== "unavailable";
  const openSettledAt =
    openRow !== undefined && openRow.state !== "unavailable"
      ? openRow.settledAt
      : undefined;
  useEffect(() => {
    if (
      !openRowAvailable ||
      selectedAgentId === null ||
      selectedSessionId === null
    )
      return;
    void inbox
      .visit(selectedAgentId, selectedSessionId)
      .catch((cause: unknown) => {
        console.error("Chat inbox or permission request failed", cause);
        return undefined;
      });
  }, [
    openRowAvailable,
    openSettledAt,
    selectedAgentId,
    selectedSessionId,
    inbox.visit,
  ]);
  const loadingSessions = inbox.status === "loading";
  const inboxFailed = inbox.status === "error";
  const reportUnlistedApprovals = useCallback((cause: unknown) => {
    showConversationToast(toastUiRef.current, {
      variant: "error",
      message: unlistedMessage(cause),
    });
  }, []);
  const awaitingApproval = useAwaitingApprovalSessions(
    connection?.capabilities,
    reportUnlistedApprovals,
  );
  const canCreateAgent = connection?.capabilities.has(agentManage) ?? false;
  const canWriteAgent =
    connection?.capabilities.has(agentSessionWrite) ?? false;
  const conversationAgents = agents.filter(converses);
  const startAgent: AppAgent | undefined =
    conversationAgents.find(
      (agent) => agent.agentId === (startAgentId ?? agentFilterId),
    ) ?? defaultAgent(conversationAgents);
  const canStart = canWriteAgent && startAgent !== undefined;
  const requestAgentAccess = () => {
    requestAccess(connection?.ui, { agents: groveAgentAccess });
  };
  const agentNotice =
    createdAgent &&
    (!createdAgent.sessionOperations.includes("agent.read") ||
      !createdAgent.sessionOperations.includes("agent.send") ||
      !createdAgent.sessionOperations.includes("agent.manage"))
      ? "Agent created. Allow Grove to read, send messages and manage its sessions to start a conversation."
      : composeDraft &&
          !openConversation &&
          !canStart &&
          createAgentMutation.isIdle
        ? "Choose an Agent to compose your game idea."
        : null;

  // "All Agents" opens the latest activity across every Agent's rows; the
  // list itself follows the rail filter.
  const allView = useMemo(
    () => buildInboxView(agents, sessions, null, openState),
    [agents, sessions, openState],
  );
  const openListRow = (agentId: string, sessionId: string) => {
    setNavOpen(false);
    selectSession(agentId, sessionId);
  };
  const openNavigationSheet = () => {
    navigationReturnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setNavOpen(true);
  };
  const listed = listedInboxRows(view).length;
  // Phones keep the list in a sheet, so only the desktop pane is ever "visible".
  const listVisible = desktop && listRailOpen;
  const emptyModelSetup =
    desktop &&
    modelsMissing &&
    agents.length === 0 &&
    listed === 0 &&
    view.unavailable.length === 0 &&
    view.unknownRows === 0 &&
    websites.rows.length === 0 &&
    !openConversation &&
    !websites.selected &&
    !directoryLoading &&
    !loadingSessions &&
    !websites.loading &&
    !inboxFailed &&
    !error &&
    !websites.failed;
  const navigationStatus: readonly AppStatusItem[] = desktop
    ? [
        {
          kind: "button",
          id: "agents",
          text: "Agents",
          expanded: agentRailOpen,
          title: agentRailOpen ? "Hide Agents" : "Show Agents",
        },
        ...(emptyModelSetup
          ? []
          : [
              {
                kind: "button" as const,
                id: "conversations",
                text: "Conversations",
                expanded: listRailOpen,
                title: listRailOpen
                  ? "Hide conversations"
                  : "Show conversations",
              },
            ]),
      ]
    : [
        {
          kind: "button",
          id: "agents",
          // A word, not a mark: released hosts know no icon that says
          // conversations, and a phone's bar has room for one short word.
          text: "Chats",
          opens: "dialog",
          expanded: navOpen,
        },
      ];
  const openLatest = (agentId: string, createIfEmpty = false) => {
    setAgentFilterId(agentId);
    setStartAgentId(agentId);
    const latest = [...allView.active, ...allView.settled]
      .filter((row) => row.agentId === agentId)
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      .at(0);
    if (latest) openListRow(agentId, latest.sessionId);
    else if (createIfEmpty) void startConversation(agentId);
  };
  const listWidthStyle: React.CSSProperties & {
    "--grove-list-width": string;
  } = { "--grove-list-width": `${String(listWidth)}px` };
  const openAgent = openConversation
    ? agentById.get(openConversation.agentId)
    : undefined;
  const facetAgent =
    agentFilterId === null ? undefined : agentById.get(agentFilterId);
  // After a reload the window reopens on the Agent last selected, or the only
  // Agent; later selections are remembered. A route that names an Agent wins.
  const agentRestored = useRef(false);
  const savedAgentId = layout.agentId;
  useEffect(() => {
    if (!layoutReady || directory.data === undefined) return;
    if (!agentRestored.current) {
      agentRestored.current = true;
      if (agentFilterId !== null || selection !== undefined) return;
      const target =
        directory.data.find((agent) => agent.agentId === savedAgentId) ??
        (directory.data.length === 1 ? directory.data[0] : undefined);
      if (target) setAgentFilterId(target.agentId);
      return;
    }
    if ((agentFilterId ?? undefined) !== savedAgentId)
      setLayout((current) => chooseAgent(current, agentFilterId));
  }, [
    layoutReady,
    directory.data,
    agentFilterId,
    selection,
    savedAgentId,
    setAgentFilterId,
    setLayout,
  ]);
  const canRenameAgent = connection?.capabilities.has(agentRename) ?? false;
  // The starter Agent is named by the host; the person renames it from here.
  const soleAgent = agents.length === 1 ? agents[0] : undefined;
  const renameTarget = facetAgent ?? soleAgent;
  const headerTitle = (
    <CardTitle level={2} className="m-0 min-w-0 flex-1 truncate text-sm">
      {websitesOnly && websites.canRead
        ? "Websites"
        : facetAgent
          ? agentLabel(facetAgent)
          : "All agents"}
    </CardTitle>
  );
  const canSetAgentAvatar = connection?.capabilities.has(agentAvatar) ?? false;
  const toolPolicy = useAgentToolPolicy(
    connection,
    facetAgent?.agentId ?? null,
  );
  const instructions = useAgentInstructions(
    connection,
    facetAgent?.agentId ?? null,
    agentTurns(inbox.items, facetAgent?.agentId ?? null),
  );
  const extensions = useAgentExtensions(
    connection,
    facetAgent?.agentId ?? null,
  );
  const fullAccess = useAgentFullAccess(
    connection,
    facetAgent?.agentId ?? null,
  );
  const settleAccessChange = useCallback(
    async (
      change: () => Promise<Readonly<{ kind: string }>>,
      refused: string,
    ) => {
      const say = (message: string) => {
        void connection?.ui
          .notify(messageNotice(message, "error", { reach: "desktop" }))
          .catch((cause: unknown) => {
            console.error("Full access toast failed", cause);
          });
      };
      try {
        if ((await change()).kind === "refused") say(refused);
      } catch (cause) {
        console.error("Agent Full access change failed", cause);
        say(failureMessage("Couldn't change Full access", cause));
      }
    },
    [connection],
  );
  const changeFullAccess = useCallback(
    async (enabled: boolean) => {
      if (facetAgent)
        await settleAccessChange(
          () =>
            fullAccess.change.mutateAsync({
              agentId: facetAgent.agentId,
              enabled,
            }),
          "Couldn't change Full access: only the owner can.",
        );
    },
    [facetAgent, fullAccess.change.mutateAsync, settleAccessChange],
  );
  const askFirst = useCallback(
    async (rule: FullAccessState["exceptions"][number]) => {
      if (facetAgent)
        await settleAccessChange(
          () =>
            fullAccess.askFirst.mutateAsync({
              agentId: facetAgent.agentId,
              rule,
            }),
          "Couldn't change this rule: you may no longer manage this App for this Agent.",
        );
    },
    [facetAgent, fullAccess.askFirst.mutateAsync, settleAccessChange],
  );
  const saveInstructions = useCallback(
    async (
      agentId: string,
      edit: { expectedContent: string | null; content: string },
    ): Promise<InstructionsSave> => {
      try {
        await withDeadline(
          instructions.save.mutateAsync({ agentId, ...edit }),
          deadlines.instructionsMs,
          "Saving the instructions",
          () =>
            AppFailureCodec.toAppError(
              homeInstructionsFailure("save", "timed_out"),
            ),
        );
        return "saved";
      } catch (cause) {
        // The dialog stays open on the draft and says what happened.
        if (cause instanceof AppError && cause.code === "CONFLICT")
          return "conflict";
        if (cause instanceof AppError && cause.code === "FILE_TOO_LARGE")
          return "too_large";
        return { failed: cause };
      }
    },
    [instructions.save.mutateAsync, deadlines.instructionsMs],
  );
  const reloadInstructions = useCallback(async () => {
    const latest = await instructions.read.refetch({ throwOnError: true });
    if (latest.data === undefined) throw new Error("No instructions file");
    return latest.data;
  }, [instructions.read.refetch]);
  const changeExtension = useCallback(
    async (change: ExtensionChange) => {
      if (!facetAgent) return;
      const known = [
        ...(extensions.read.data?.attached ?? []),
        ...(extensions.read.data?.available ?? []),
      ].find((item) => item.installationId === change.installationId);
      const label = known?.name ?? "that App";
      const say = (message: string) => {
        void connection?.ui
          .notify(messageNotice(message, "error", { reach: "desktop" }))
          .catch((cause: unknown) => {
            console.error("Extensions toast failed", cause);
          });
      };
      try {
        const result = await extensions.change.mutateAsync({
          agentId: facetAgent.agentId,
          ...change,
        });
        if ("error" in result)
          say(extensionRefusal(change.kind, label, result.error));
      } catch (cause) {
        console.error("Agent extension change failed", cause);
        // The host refused this App for this Agent; the network is fine.
        say(
          cause instanceof AppError && cause.code === "CAPABILITY_DENIED"
            ? `Couldn't ${change.kind} ${label}: this App isn't allowed to change this Agent's extensions.`
            : failureMessage(`Couldn't ${change.kind} ${label}`, cause),
        );
      }
    },
    [
      connection,
      facetAgent,
      extensions.read.data,
      extensions.change.mutateAsync,
    ],
  );
  const notifyInstructions = useCallback(
    (notice: NoticeInput) => {
      void connection?.ui
        .notify({ ...notice, reach: "desktop" })
        .catch((cause: unknown) => {
          console.error("Instructions toast failed", cause);
        });
    },
    [connection],
  );

  const pickerAgentId = selectedAgentId ?? agentFilterId;
  const pickerAgent =
    pickerAgentId === null ? undefined : agentById.get(pickerAgentId);
  const homeInstructions = useAgentInstructions(
    connection,
    pickerAgentId,
    agentTurns(inbox.items, pickerAgentId),
  );
  const changingHome = useRef(false);
  const failedHome = useRef<{
    target: OpenConversation;
    computerId: string;
    requestId: string;
    agentName: string;
  } | null>(null);
  const homeNotice = "grove-home-selection";
  const showHomeFailure = useCallback(
    async (cause: unknown, input: NonNullable<typeof failedHome.current>) => {
      failedHome.current = input;
      try {
        await connection?.ui.clearNotice(homeNotice);
        await connection?.ui.notify(
          failureNotice(
            `Couldn't change ${input.agentName}'s Computer`,
            cause,
            { key: homeNotice, actions: [{ id: "retry", label: "Try again" }] },
          ),
        );
      } catch (noticeCause) {
        console.error("Computer failure notice unavailable", noticeCause);
      }
    },
    [connection],
  );
  const homeSelection = useMutation({
    mutationFn: async (input: NonNullable<typeof failedHome.current>) => {
      if (!connection) throw new Error("The Agent connection is unavailable");
      await connection.ui.clearNotice(homeNotice);
      const selectAgentComputer = await loadConversationCode(async () => {
        const module = await import("./parakeet-conversation.js");
        return module.selectAgentComputer;
      });
      await selectAgentComputer(
        connection,
        input.target,
        input.computerId,
        input.requestId,
      );
    },
    onSuccess: async (_result, input) => {
      failedHome.current = null;
      await queryClient.invalidateQueries({
        queryKey: queryKeys.of(
          connection,
          "agent-instructions",
          input.target.agentId,
        ),
      });
    },
    onError: showHomeFailure,
    onSettled: () => {
      changingHome.current = false;
    },
  });
  const chooseComputer = (computerId: string) => {
    if (!openConversation || !pickerAgent || changingHome.current) return;
    changingHome.current = true;
    homeSelection.mutate({
      target: openConversation,
      computerId,
      requestId: correlationKey(),
      agentName: pickerAgent.name,
    });
  };
  useEffect(
    () =>
      connection?.ui.onNoticeAction((action) => {
        if (
          action.key === usageNotice &&
          action.actionId === billingAction.id
        ) {
          openBilling(connection.ui);
          return;
        }
        if (
          action.key !== homeNotice ||
          action.actionId !== "retry" ||
          !failedHome.current ||
          changingHome.current
        )
          return;
        changingHome.current = true;
        homeSelection.mutate(failedHome.current);
      }),
    [connection, homeSelection.mutate],
  );
  const shownRepairFailure = useRef<string | null>(null);
  const repairFailure = homeInstructions.read.data?.homeRepair;
  useEffect(() => {
    if (!openConversation || !pickerAgent) return;
    if (
      repairFailure?.state !== "failed" ||
      openConversation.agentId !== pickerAgent.agentId
    )
      return;
    const key = `${pickerAgent.agentId}:${String(repairFailure.at)}:${repairFailure.reason}`;
    if (shownRepairFailure.current === key) return;
    shownRepairFailure.current = key;
    if (changingHome.current) return;
    void showHomeFailure(new Error(repairFailure.reason), {
      target: openConversation,
      computerId: repairFailure.computerId,
      requestId: correlationKey(),
      agentName: pickerAgent.name,
    });
  }, [repairFailure, openConversation, pickerAgent, showHomeFailure]);
  const agentComputer = useAgentComputer(
    pickerAgentId,
    homeInstructions.read,
    computerChoices,
  );
  const pickerItems: AppStatusItem[] = [
    ...(connection?.capabilities.has(agentManage)
      ? [
          {
            kind: "picker" as const,
            id: "home-computer",
            text: "Computer",
            plural: "Computers",
            value: agentComputer.computerId,
            placeholder: agentComputer.reading
              ? "Loading"
              : "Choose a Computer",
            disabled:
              !openConversation ||
              homeSelection.isPending ||
              agentComputer.reading ||
              computerChoices.isPending,
            options: agentComputer.computers.map((computer) => ({
              id: computer.computerId,
              text: statusText(computer.name),
            })),
          },
        ]
      : []),
    {
      kind: "picker",
      id: "conversation-agent",
      text: "Agent",
      plural: "Agents",
      value: pickerAgentId,
      placeholder: "Choose an Agent",
      disabled: starting,
      options: agents.map((agent) => ({
        id: agent.agentId,
        text: statusText(agent.name),
      })),
    },
  ];
  useWindowStatus(
    connection,
    [
      ...pickerItems,
      ...navigationStatus,
      ...(besideConversation === null
        ? []
        : [
            {
              kind: "button" as const,
              id: "close-beside",
              text: "Close beside",
              title: "Close beside conversation",
            },
          ]),
    ],
    (action) => {
      if (creation !== null) return false;
      if (
        action.itemId === "conversation-agent" &&
        action.optionId &&
        agents.some((agent) => agent.agentId === action.optionId)
      ) {
        openLatest(action.optionId, true);
        return true;
      }
      if (
        action.itemId === "home-computer" &&
        action.optionId &&
        computerChoices.data?.some(
          (computer) => computer.computerId === action.optionId,
        )
      ) {
        chooseComputer(action.optionId);
        return true;
      }
      if (action.itemId === "close-beside" && besideConversation !== null) {
        besideOpener?.clear();
      } else if (desktop && action.itemId === "agents") {
        setAgentRailOpen((open) => !open);
      } else if (desktop && action.itemId === "conversations") {
        setListRailOpen((open) => !open);
      } else if (!desktop && action.itemId === "agents") {
        if (navOpen) setNavOpen(false);
        else openNavigationSheet();
      } else return false;
      return true;
    },
  );

  // With an Agent present and nothing to pick up, open a conversation with it: the
  // composer is the first thing on screen, and Grove open → type → Enter sends.
  // The Websites view lists no Agent rows, but choosing it is not "nothing to
  // pick up": it must not start a conversation and leave the view.
  // Opening a creation dialog is the person's own choice: it ends the
  // automatic start for good, so nothing starts behind it or after it closes.
  // A Grove too narrow for its list (Quick chat's window is one) must not stop
  // on an empty "Pick up a conversation" pane with no composer: it opens the
  // most recent conversation, ready to type. With nothing to pick up, the
  // automatic start below gives the same: a fresh composer. Once per mount, so
  // a person who deleted or left that conversation is not pulled back in.
  const resumedRecent = useRef(false);
  const [readyToType, setReadyToType] = useState(false);
  const recent = mostRecentRow(view);
  const recentOverall = mostRecentRow(allView);
  // Bumped by each Quick chat request: the composer in view takes the caret.
  const [focusRequest, setFocusRequest] = useState<string | undefined>();
  /** The conversations that can be opened, the most recently active first. */
  const openable = useMemo(
    () =>
      sessions
        .flatMap((session) =>
          session.state === "unavailable" ? [] : [session],
        )
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt),
    [sessions],
  );
  // A reload comes back to the chat the person last opened, at any width.
  useEffect(() => {
    if (
      services.autoOpen !== true ||
      resumedRecent.current ||
      savedChat === undefined ||
      !connection ||
      websitesOnly ||
      websites.loading ||
      websites.selected !== undefined ||
      openConversation ||
      pendingSelection !== null ||
      openRequest !== null ||
      creation !== null ||
      directoryLoading ||
      loadingSessions ||
      startingAgentId !== null ||
      startingRef.current
    )
      return;
    // A list that could not be read says nothing about what is gone.
    const known = inboxFailed ? null : savedChat;
    const theirs = known
      ? openable.find((row) => row.sessionId === known.sessionId)
      : undefined;
    if (known && !theirs) saveChat(null);
    const fallback =
      (known && openable.find((row) => row.agentId === known.agentId)) ??
      (measuredDesktop === false ? recent : null);
    const target = theirs ?? fallback;
    if (!target) return;
    resumedRecent.current = true;
    if (measuredDesktop === false) setReadyToType(true);
    selectSession(target.agentId, target.sessionId, false, target !== theirs);
  }, [
    connection,
    creation,
    directoryLoading,
    inboxFailed,
    loadingSessions,
    measuredDesktop,
    openConversation,
    openRequest,
    openable,
    pendingSelection,
    recent,
    saveChat,
    savedChat,
    selectSession,
    services.autoOpen,
    startingAgentId,
    websites.loading,
    websites.selected,
    websitesOnly,
  ]);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (creation !== null) autoStarted.current = true;
    if (
      services.autoOpen !== true ||
      autoStarted.current ||
      !connection ||
      websitesOnly ||
      openConversation ||
      openRequest !== null ||
      directoryLoading ||
      loadingSessions ||
      inboxFailed ||
      error ||
      listed > 0 ||
      startAgent?.hosting !== "hosted" ||
      !canWriteAgent ||
      startingAgentId !== null
    )
      return;
    autoStarted.current = true;
    setReadyToType(true);
    void startConversation(startAgent.agentId, "auto", true);
  }, [
    canWriteAgent,
    connection,
    creation,
    directoryLoading,
    error,
    inboxFailed,
    listed,
    loadingSessions,
    openConversation,
    openRequest,
    services.autoOpen,
    startAgent,
    startConversation,
    startingAgentId,
    websitesOnly,
  ]);

  // Quick chat asks for a composer at any width: an empty compose request.
  // The conversation already open and selected keeps the caret (a person
  // typing in it is not switched away); otherwise the most recent conversation
  // opens, or a new one starts when there is none. It waits for the directory
  // and sessions, so a request made while Grove loads is not dropped, and a
  // request made while an open or start is already under way (a second press)
  // only asks for focus: it never starts a second conversation.
  useEffect(() => {
    if (!connection || openRequest?.kind !== "compose") return;
    if (openRequest.text !== "") return;
    if (handledOpenRequestId.current === openRequest.requestId) return;
    const { requestId } = openRequest;
    const underway =
      pendingSelection !== null ||
      starting ||
      startingRef.current ||
      startingAgentId !== null;
    if (underway || openConversation) {
      handledOpenRequestId.current = requestId;
      setReadyToType(true);
      setFocusRequest(requestId);
      return;
    }
    if (directoryLoading || loadingSessions) return;
    handledOpenRequestId.current = requestId;
    setReadyToType(true);
    setFocusRequest(requestId);
    if (recentOverall !== null) {
      resumedRecent.current = true;
      selectSession(recentOverall.agentId, recentOverall.sessionId);
    } else if (startAgent?.hosting === "hosted" && canWriteAgent) {
      autoStarted.current = true;
      // The person asked to write, so the composer comes into view.
      setNavOpen(false);
      void startConversation(startAgent.agentId, "auto");
    } else setCreation(conversationAgents.length > 0 ? "session" : "agent");
  }, [
    canWriteAgent,
    conversationAgents.length,
    connection,
    directoryLoading,
    loadingSessions,
    openConversation,
    openRequest,
    pendingSelection,
    recentOverall,
    selectSession,
    startAgent,
    startConversation,
    starting,
    startingAgentId,
  ]);

  // The top bar's Quick chat names whose chat it wants, and for a composer:
  // that chat, else the Agent's latest, else a new one with a hosted Agent.
  // With no chat named, that Agent's chat already in view stays.
  const composerAsked = useRef<string | null>(null);
  useEffect(() => {
    if (!connection || openRequest?.kind !== "navigate") return;
    const param = (key: string) =>
      openRequest.params.find((entry) => entry.key === key)?.value;
    const agentId = param("agent");
    const sessionId = param("session");
    if (param("focus") !== "composer" || !agentId) return;
    if (composerAsked.current === openRequest.requestId) return;
    const underway =
      pendingSelection !== null ||
      starting ||
      startingRef.current ||
      startingAgentId !== null;
    if (!underway && (directoryLoading || loadingSessions)) return;
    composerAsked.current = openRequest.requestId;
    setReadyToType(true);
    setFocusRequest(openRequest.requestId);
    if (underway) return;
    // The chat on screen is not gone only because its row has not arrived yet.
    if (
      sessionId !== undefined &&
      (inboxFailed ||
        openConversation?.sessionId === sessionId ||
        openable.some((row) => row.sessionId === sessionId))
    ) {
      selectSession(agentId, sessionId, true);
      return;
    }
    if (sessionId === undefined && openConversation?.agentId === agentId)
      return;
    if (sessionId !== undefined) saveChat(null);
    setNavOpen(false);
    const first = defaultAgent(agents);
    const named = agents.find((agent) => agent.agentId === agentId);
    const latest = openable.find(
      (row) => row.agentId === (named ? agentId : first?.agentId),
    );
    if (latest) {
      selectSession(latest.agentId, latest.sessionId, true);
      return;
    }
    // A named Agent is an automatic start too, not the person's explicit choice.
    const target =
      sessionId === undefined && named
        ? (defaultAgent([named]) ?? first)
        : first;
    if (!target) {
      setCreation(conversationAgents.length > 0 ? "session" : "agent");
      return;
    }
    if (!canWriteAgent) return;
    // The Team's very first chat opens as it does on its own, greeting and all.
    autoStarted.current = true;
    const cause = sessions.length === 0 ? "auto" : "person";
    void startConversation(target.agentId, cause);
  }, [
    agents,
    canWriteAgent,
    connection,
    conversationAgents.length,
    directoryLoading,
    inboxFailed,
    loadingSessions,
    openConversation,
    openRequest,
    openable,
    pendingSelection,
    saveChat,
    selectSession,
    sessions,
    startConversation,
    starting,
    startingAgentId,
  ]);

  const openAgentId = openConversation?.agentId;
  const openSessionId = openConversation?.sessionId;
  useEffect(() => {
    if (openAgentId === undefined || openSessionId === undefined) return;
    if (unasked.current === chatKey(openAgentId, openSessionId)) return;
    saveChat({ agentId: openAgentId, sessionId: openSessionId });
  }, [openAgentId, openSessionId, saveChat]);
  const chatOpening = useMemo<ChatOpening>(
    () => ({
      chosen: (agentId, sessionId) =>
        unasked.current !== chatKey(agentId, sessionId),
      used: (agentId, sessionId) => {
        if (unasked.current !== chatKey(agentId, sessionId)) return;
        unasked.current = null;
        saveChat({ agentId, sessionId });
      },
    }),
    [saveChat],
  );

  // True once the automatic open and start above have run on settled data, so
  // the empty state can only show after both have declined.
  const [autoDecided, setAutoDecided] = useState(services.autoOpen !== true);
  useEffect(() => {
    if (
      !autoDecided &&
      measuredDesktop !== null &&
      connection &&
      !directoryLoading &&
      !loadingSessions
    )
      setAutoDecided(true);
  }, [
    autoDecided,
    connection,
    directoryLoading,
    loadingSessions,
    measuredDesktop,
  ]);
  const renameAgent = useCallback(
    async (agentId: string, name: string): Promise<boolean> => {
      if (!connection) return false;
      try {
        await renameAgentMutation.mutateAsync({ agentId, name });
        return true;
      } catch {
        // The form presents its own refused state below the field.
        return false;
      }
    },
    [connection, renameAgentMutation.mutateAsync],
  );
  const setAgentAvatar = useCallback(
    async (agentId: string, avatar: Avatar): Promise<boolean> => {
      if (!connection) return false;
      try {
        await setAgentAvatarMutation.mutateAsync({ agentId, avatar });
        return true;
      } catch {
        // The dialog stays open on the draft; the next Save retries.
        return false;
      }
    },
    [connection, setAgentAvatarMutation.mutateAsync],
  );
  // One toast says what happened or why nothing did.
  const settleArchive = async (
    change: () => Promise<AppAgentArchiveResult>,
    done: string,
    failed: string,
  ): Promise<boolean> => {
    const ui = connection?.ui ?? null;
    const say = (message: string, variant: "success" | "error") => {
      showConversationToast(ui, { message, variant });
    };
    try {
      const result = await change();
      if ("refused" in result) {
        const why = archiveRefusals[result.refused];
        // A cause longer than a title must not be cut mid-word, so it has its own line.
        showConversationNotice(ui, {
          ...messageNotice(failed, "error", { reach: "desktop" }),
          cause: `${why.charAt(0).toUpperCase()}${why.slice(1)}.`,
        });
        return false;
      }
      say(
        result.settled
          ? done
          : `${done} Lists and its schedules follow in a minute.`,
        "success",
      );
      return true;
    } catch (cause) {
      console.error("Agent archive change failed", cause);
      showConversationNotice(
        ui,
        failureNotice(failed, cause, { reach: "desktop" }),
      );
      return false;
    }
  };
  const archiveAgent = async (agent: AppAgent): Promise<boolean> => {
    const { agentId } = agent;
    const label = agentLabel(agent);
    const archived = await settleArchive(
      () => archiveAgentMutation.mutateAsync({ agentId }),
      `${label} is archived.`,
      `${label} wasn't archived`,
    );
    if (!archived) return false;
    if (agentFilterId === agentId) setAgentFilterId(null);
    if (startAgentId === agentId) setStartAgentId(null);
    if (openConversation?.agentId === agentId) conversationView?.leave(true);
    return true;
  };
  const restoreAgent = (agent: AppAgent): Promise<boolean> => {
    const label = agentLabel(agent);
    return settleArchive(
      () => restoreAgentMutation.mutateAsync({ agentId: agent.agentId }),
      `${label} is back.`,
      `${label} wasn't restored`,
    );
  };
  const archivedRead: ArchivedAgentsRead =
    archivedAgents.data !== undefined
      ? { status: "read", agents: archivedAgents.data }
      : archivedAgents.error !== null
        ? {
            status: "failed",
            reason: failureMessage(
              "Archived Agents couldn't be loaded",
              archivedAgents.error,
            ),
            retry: () => {
              void archivedAgents.refetch();
            },
          }
        : { status: "loading" };
  const archiveControl =
    canCreateAgent && !websitesOnly ? (
      <ArchiveAgentControl
        agent={renameTarget}
        working={sessions.some(
          (row) =>
            row.agentId === renameTarget?.agentId && row.state === "running",
        )}
        archive={archiveAgent}
        archived={archivedRead}
        onOpenArchived={setArchivedOpen}
        restore={restoreAgent}
        failed={(change, name, cause) => {
          console.error("Agent archive change threw", cause);
          showConversationNotice(
            connection?.ui ?? null,
            failureNotice(
              `${change === "archive" ? "Archiving" : "Restoring"} ${name} didn't finish`,
              cause,
              { reach: "desktop" },
            ),
          );
        }}
      />
    ) : null;
  const approveAgentTools = useCallback(() => {
    const status = toolPolicy.status.data;
    if (!facetAgent || status === undefined || status === null) return;
    toolPolicy.approve.mutate({
      agentId: facetAgent.agentId,
      expectedRevision: status.revision,
    });
  }, [facetAgent, toolPolicy.status.data, toolPolicy.approve]);

  const openCreation = useCallback(
    (kind: "agent" | "session") => {
      if (
        !connection ||
        creatingAgent ||
        startingAgentId !== null ||
        startingRef.current ||
        (kind === "agent" && !canCreateAgent)
      )
        return;
      if (kind === "agent" && modelsMissing) {
        void connection.ui
          .notify(
            messageNotice(connectModelFirst, "info", { reach: "desktop" }),
          )
          .catch((cause: unknown) => {
            console.error("Grove toast failed", cause);
          });
        return;
      }
      // Opening the person's dialog supersedes an automatic preparation even
      // if its member-storage claim has not returned yet.
      const preparing = conversationView?.snapshot().state.creating;
      // createFailed only releases this ticket: it sets no error and emits
      // no effects, so abandoning preparation shows neither Retry nor a toast.
      if (preparing?.cause === "auto")
        conversationView?.createFailed(preparing.ticket);
      // Swapping dialogs keeps the original trigger, not a field about to unmount.
      if (creation === null)
        dialogReturnFocus.current = navOpen
          ? navigationReturnFocus.current
          : document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
      setNavOpen(false);
      if (kind === "session")
        setStartAgentId(
          openAgent?.agentId ??
            agentFilterId ??
            conversationAgents.at(0)?.agentId ??
            null,
        );
      setCreation(kind);
    },
    [
      connection,
      conversationView,
      creatingAgent,
      startingAgentId,
      canCreateAgent,
      modelsMissing,
      creation,
      navOpen,
      openAgent?.agentId,
      agentFilterId,
      conversationAgents,
    ],
  );
  const canOpenCreation =
    connection !== null && !creatingAgent && startingAgentId === null;
  const groveRuntime = useGroveCommands(
    {
      createSession: canOpenCreation
        ? () => {
            openCreation("session");
          }
        : undefined,
      createAgent:
        canOpenCreation && canCreateAgent
          ? () => {
              openCreation("agent");
            }
          : undefined,
      setDraft: (text) => {
        if (
          locked ||
          !openConversation ||
          !connection?.capabilities.has(agentSessionWrite) ||
          !agents.some(
            (agent) =>
              agent.agentId === openConversation.agentId &&
              agent.sessionOperations.includes("agent.send"),
          )
        )
          return false;
        setComposeDraft({ requestId: correlationKey(), text });
        return true;
      },
      newConversation: () => {
        if (openConversation) void startConversation(openConversation.agentId);
      },
      stopAll:
        openConversation && connection?.capabilities.has(agentStop)
          ? () => {
              void stopAgentTree(connection, openConversation.agentId);
            }
          : undefined,
      openPermissions: () => {
        // An empty request opens this App's permissions in the host.
        requestAccess(connection?.ui, {});
      },
    },
    connection?.commands,
  );

  // The failed conversation read says why, once: in the list where the list is
  // on screen, else in the pane (a phone's list is a closed sheet, and the
  // desktop list can be hidden), so it never shows twice or not at all.
  const inboxFailureAlert = inboxFailed ? (
    <Alert
      className="inbox-error"
      tone="error"
      title="Conversations are unavailable."
      description={inbox.error?.message}
      action={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            inbox.refresh();
          }}
        >
          Retry conversations
        </Button>
      }
    />
  ) : null;
  const inboxFailureInPane = !listVisible && !navOpen;

  const startingAgent = startAgent ?? openAgent;
  // A composer never takes focus from an open create dialog, including the
  // loading composer that can mount after the dialog does.
  const composerAutoFocus = (desktop || readyToType) && creation === null;
  // While it opens, a conversation Grove starts by itself has one loading line
  // at one place.
  const opensItself =
    !reloadRequired &&
    !issuesShown &&
    !websitesOnly &&
    websites.selected === undefined &&
    (startingItself ||
      (selfStarted !== null && sameTarget(selfStarted, pendingSelection)) ||
      (sameTarget(selfStarted, openConversation) && awaitingComposer) ||
      (openConversation === null &&
        pendingSelection === null &&
        !starting &&
        (connection === null ||
          directoryLoading ||
          (!autoDecided && agents.length > 0))));
  const startingPane = (
    <StartingConversation
      agent={startingAgent}
      draft={startDraft.draft}
      onDraft={startDraft.change}
      autoFocus={composerAutoFocus}
      waiting={opensItself}
    />
  );

  return (
    <main
      ref={appRoot}
      className="inbox-app grove-shell @container/grove relative flex h-full min-h-0 bg-base-200 font-sans text-base-content"
      data-inbox-app
      data-conversation={
        (!websitesOnly && !!openConversation) ||
        websites.selected !== undefined ||
        issuesShown
      }
    >
      {connection ? (
        <>
          <CreateAgentDialog
            appWindow={connection.window}
            open={creation === "agent"}
            pending={creatingAgent}
            error={agentCreationError}
            addCredit={
              createAgentMutation.error instanceof AppError &&
              createAgentMutation.error.code === "INSUFFICIENT_CREDIT"
                ? () => connection.ui.openTeamBilling()
                : null
            }
            computers={
              computerChoices.isError
                ? {
                    status: "unavailable",
                    message:
                      "Your Computers could not be loaded. New Computer and No Computer still work.",
                  }
                : computerChoices.isPending
                  ? { status: "loading" }
                  : computerChoices.data === null
                    ? { status: "not-offered" }
                    : { status: "offered", computers: computerChoices.data }
            }
            create={createAgent}
            onClose={() => {
              setCreation(null);
            }}
            returnFocus={dialogReturnFocus}
          />
          {creation === "session" ? (
            <CreateSessionDialog
              open
              agents={canWriteAgent ? conversationAgents : []}
              defaultAgentId={startAgent?.agentId ?? null}
              start={startConversation}
              pending={startingAgentId !== null}
              onClose={() => {
                setCreation(null);
              }}
              onNewAgent={
                canCreateAgent
                  ? () => {
                      setCreation("agent");
                    }
                  : undefined
              }
              returnFocus={dialogReturnFocus}
            />
          ) : null}
        </>
      ) : null}
      {measuredDesktop === null ? null : (
        <NavigationRails
          desktop={desktop}
          open={navOpen}
          onOpenChange={setNavOpen}
          returnFocus={navigationReturnFocus}
        >
          <AgentRail
            open={agentRailOpen}
            agents={agents}
            agentActivity={agentActivity}
            agentFilterId={agentFilterId}
            websitesSelected={websitesOnly}
            websitesVisible={websites.canRead}
            issuesSelected={issuesShown}
            issuesVisible={canReadIssues}
            canCreate={connection !== null && canCreateAgent}
            modelsMissing={modelsMissing}
            createOpen={creation === "agent"}
            menu={archiveControl}
            onAll={() => {
              setAgentFilterId(null);
              setWebsitesOnly(false);
              setIssuesOpen(false);
            }}
            onWebsites={() => {
              setAgentFilterId(null);
              setWebsitesOnly(true);
              setIssuesOpen(false);
            }}
            onIssues={() => {
              setNavOpen(false);
              setWebsitesOnly(false);
              setIssuesOpen(true);
            }}
            onAgent={(agentId) => {
              setWebsitesOnly(false);
              setIssuesOpen(false);
              openLatest(agentId);
            }}
            onCreate={() => {
              openCreation("agent");
            }}
          />
          {emptyModelSetup ? null : (
            <aside
              id="grove-list-rail"
              className={`inbox-sidebar group relative min-h-0 min-w-0 flex-1 flex-col border-r border-base-300 @min-[900px]/grove:w-[var(--grove-list-width)] @min-[900px]/grove:flex-none ${listRailOpen ? "flex" : "flex @min-[900px]/grove:hidden"}`}
              style={listWidthStyle}
              aria-label="Conversations"
            >
              {desktop ? (
                <ResizeHandle
                  aria-label="Conversation list width"
                  aria-controls="grove-list-rail"
                  className="absolute right-0 top-1/2 z-10 translate-x-1/2 -translate-y-1/2"
                  orientation="vertical"
                  value={listWidth}
                  min={listWidthBounds.min}
                  max={listWidthBounds.max}
                  onValueChange={(width) => {
                    setListWidth(() => width);
                  }}
                  onDoubleClick={() => {
                    setListWidth(() => listWidthBounds.initial);
                  }}
                  {...listResize}
                />
              ) : null}
              {/* Each per-Agent control remounts for a new Agent; their keys
                  share this parent, so each carries its own prefix. */}
              <header
                className="inbox-header flex h-8 flex-none items-center gap-1 border-b border-base-300 pl-[9px] pr-1"
                ref={headerRef}
              >
                {renameTarget && (canRenameAgent || canSetAgentAvatar) ? (
                  <EditAgentControl
                    appWindow={connection?.window}
                    key={`edit:${renameTarget.agentId}`}
                    agentId={renameTarget.agentId}
                    name={renameTarget.name}
                    avatar={renameTarget.avatar}
                    {...(canRenameAgent ? { rename: renameAgent } : {})}
                    {...(canSetAgentAvatar
                      ? { setAvatar: setAgentAvatar }
                      : {})}
                    title={headerTitle}
                  />
                ) : (
                  headerTitle
                )}
                {facetAgent && instructions.canUse ? (
                  <AgentInstructionsControl
                    key={`instructions:${facetAgent.agentId}`}
                    agentId={facetAgent.agentId}
                    name={facetAgent.name}
                    file={instructions.read.data}
                    waiting={
                      instructions.read.failureReason?.code ===
                      "COMPUTER_REFUSED"
                    }
                    reading={instructions.read.isFetching}
                    failure={instructions.failure}
                    editing={instructions.editing}
                    open={instructions.open}
                    change={instructions.change}
                    save={saveInstructions}
                    reload={reloadInstructions}
                    notify={notifyInstructions}
                  />
                ) : null}
                {facetAgent && extensions.canUse ? (
                  <AgentExtensionsControl
                    key={`extensions:${facetAgent.agentId}`}
                    agentId={facetAgent.agentId}
                    name={facetAgent.name}
                    extensions={extensions.read.data ?? undefined}
                    loading={extensions.read.isPending}
                    change={changeExtension}
                  />
                ) : null}
                {facetAgent && fullAccess.canUse ? (
                  <AgentFullAccessControl
                    key={`full-access:${facetAgent.agentId}`}
                    agentId={facetAgent.agentId}
                    name={facetAgent.name}
                    state={fullAccess.read.data ?? undefined}
                    loading={fullAccess.read.isPending}
                    change={changeFullAccess}
                    askFirst={askFirst}
                  />
                ) : null}
                {connection && (canStart || canCreateAgent) ? (
                  <IconButton
                    aria-label="New conversation"
                    aria-haspopup="dialog"
                    disabled={starting}
                    icon={<SquarePen />}
                    iconSize="sm"
                    size="sm"
                    onClick={() => {
                      openCreation("session");
                    }}
                  />
                ) : null}
                {desktop ? null : (
                  <IconButton
                    aria-label="Close agents and conversations"
                    icon={<X />}
                    iconSize="sm"
                    size="sm"
                    onClick={() => {
                      setNavOpen(false);
                    }}
                  />
                )}
              </header>
              {facetAgent && toolPolicy.canRead ? (
                <AllowAppToolsControl
                  status={toolPolicy.status.data}
                  approving={toolPolicy.approve.isPending}
                  onApprove={approveAgentTools}
                />
              ) : null}
              {agentNotice ? (
                <Alert
                  tone="info"
                  title={agentNotice}
                  action={
                    <Button
                      variant="ghost"
                      onClick={() => {
                        requestAccess(connection?.ui, {
                          agents: conversationAccess,
                        });
                      }}
                    >
                      Allow conversation access
                    </Button>
                  }
                />
              ) : null}
              {connection &&
              agents.length > 0 &&
              !canStart &&
              !canCreateAgent ? (
                <section
                  className="inbox-create inbox-access flex flex-col items-start gap-3 border-b border-base-300 py-2"
                  aria-labelledby="inbox-agent-access-title"
                >
                  <CardTitle
                    level={2}
                    id="inbox-agent-access-title"
                    className="inbox-access-title m-0"
                  >
                    Let Grove manage your Agents
                  </CardTitle>
                  <p>
                    Grove creates Agents and carries their conversations. Your
                    Team decides what it may do.
                  </p>
                  <Button size="sm" onClick={requestAgentAccess}>
                    Allow Agent access
                  </Button>
                </section>
              ) : null}
              {error ? (
                <Alert
                  className="inbox-error"
                  tone="error"
                  title={error}
                  action={
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void directory.refetch();
                      }}
                    >
                      Try again
                    </Button>
                  }
                />
              ) : null}
              {inboxFailureInPane ? null : inboxFailureAlert}
              <ScrollArea
                key={agentFilterId}
                ref={listViewport}
                className="inbox-surface min-h-0 flex-1"
                aria-label="Conversations"
              >
                {!connection ? (
                  <p className="inbox-empty m-0 px-2 py-3 text-sm text-(--stipe-fg-muted)">
                    Connect to the host to browse Agents.
                  </p>
                ) : directoryLoading ? (
                  <RowsSkeleton />
                ) : (
                  <InboxList
                    scope={websitesOnly ? "websites" : "conversations"}
                    viewport={listViewport}
                    view={view}
                    agents={agentById}
                    agentFilterId={agentFilterId}
                    loading={loadingSessions || websites.loading}
                    failed={!!error || inboxFailed || websites.failed}
                    showEmptyState={
                      agents.length > 0 &&
                      (!websitesOnly || (!desktop && navOpen))
                    }
                    pendingSelection={pendingSelection}
                    selectedAgentId={selectedAgentId}
                    selectedSessionId={starting ? null : selectedSessionId}
                    onSelect={openListRow}
                    onDelete={
                      canWriteAgent
                        ? (agentId, sessionId) => {
                            deleteMutation.mutate({ agentId, sessionId });
                          }
                        : undefined
                    }
                    deleting={
                      deleteMutation.isPending ? deleteMutation.variables : null
                    }
                    websites={websites.rows.filter(
                      (row) =>
                        agentFilterId === null || row.agentId === agentFilterId,
                    )}
                    selectedWebsite={websites.selected}
                    awaitingApproval={awaitingApproval}
                    onSelectWebsite={openWebsite}
                  />
                )}
              </ScrollArea>
            </aside>
          )}
          {desktop && !listRailOpen && !emptyModelSetup ? (
            // The hidden list keeps its own way back, so a saved layout can
            // never leave the person with no list and no control for it.
            <div className="flex w-10 flex-none flex-col items-center border-r border-base-300 pt-1">
              <IconButton
                aria-label="Show conversations"
                aria-controls="grove-list-rail"
                aria-expanded={false}
                icon={<PanelLeftOpen />}
                iconSize="sm"
                size="sm"
                onClick={() => {
                  setListRailOpen(() => true);
                }}
              />
            </div>
          ) : null}
        </NavigationRails>
      )}
      <section
        className="inbox-conversation-shell relative flex min-h-0 min-w-0 flex-1 flex-col"
        aria-label="Conversation"
      >
        <TeamNotices app={connection} />
        {reloadRequired ? <ReloadChat /> : null}
        {issuesShown ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <IssueBoard connection={connection} active />
          </div>
        ) : websites.selected ? (
          <Suspense fallback={null}>
            <WebsiteConversation inbox={websites} ui={connection?.ui ?? null} />
          </Suspense>
        ) : websitesOnly && websites.loading ? (
          <PaneLoading />
        ) : starting || (startingItself && !websitesOnly) ? (
          startingPane
        ) : pendingSelection !== null && openConversation === null ? (
          <PaneLoading />
        ) : openConversation && !websitesOnly ? (
          <Conversation
            open={openConversation}
            loading={awaitingComposer ? startingPane : undefined}
            onReady={settleHandoff}
            connection={connection}
            commands={groveRuntime}
            renderConversation={services.renderConversation}
            composeDraft={
              draftFor(composeDraft, openConversation) ??
              draftFor(handedOver, openConversation)
            }
            onPrefilled={() => {
              setComposeDraft(null);
            }}
            onForked={onForked}
            onOpen={openBeside}
            models={appContext?.setup?.models}
            autoFocus={composerAutoFocus}
            focusRequest={focusRequest}
            opening={locked}
            agentName={openAgent?.name}
            reportsActivity={chatOpening}
          />
        ) : reloadRequired ? (
          <p className="m-auto text-sm text-dim">Chat couldn't load.</p>
        ) : opensItself ? null : websitesOnly &&
          !websites.loading &&
          !websites.failed &&
          !error ? (
          !desktop && navOpen ? null : (
            <EmptyState
              className="inbox-empty"
              variant="list"
              description={null}
              title={
                websites.rows.length
                  ? "Choose a website chat"
                  : "No website chats yet"
              }
            />
          )
        ) : connection &&
          modelsMissing &&
          agents.length === 0 &&
          canCreateAgent ? (
          // With an Agent to talk to, the chat itself asks for the model.
          <ModelSetup
            connection={connection}
            navigation={
              desktop
                ? undefined
                : { open: navOpen, onOpen: openNavigationSheet }
            }
          />
        ) : agents.length === 0 && !error ? (
          <EmptyState
            className="inbox-empty"
            variant="list"
            title={
              canCreateAgent ? "No Agents yet" : "Grove has no Agent access"
            }
            description={
              canCreateAgent
                ? "Create an Agent to start a conversation."
                : "Your Team decides whether Grove may list and create Agents."
            }
            actionList={
              canCreateAgent
                ? [
                    {
                      label: "New Agent",
                      icon: <Plus />,
                      onSelect: () => {
                        openCreation("agent");
                      },
                    },
                  ]
                : [
                    {
                      label: "Allow Agent access",
                      icon: <ShieldCheck />,
                      onSelect: requestAgentAccess,
                    },
                  ]
            }
          />
        ) : !autoDecided ? (
          // The automatic open or start decides in the effects above. Until
          // they have, the pane is still loading, never an empty state.
          <PaneLoading />
        ) : inboxFailureInPane && inboxFailureAlert ? (
          <div className="inbox-empty m-auto w-full max-w-[28rem] p-3">
            {inboxFailureAlert}
          </div>
        ) : (
          <EmptyState
            className="inbox-empty"
            variant="list"
            title={
              listed > 0
                ? "Pick up a conversation"
                : startAgent
                  ? `No conversations with ${agentLabel(startAgent)} yet`
                  : "No conversations yet"
            }
            description={
              listed > 0
                ? `${listVisible ? "Choose one from the list" : "Open the conversation list to choose one"}, or ask for something new.`
                : "Ask an Agent for something and the conversation is kept here."
            }
            actionList={[
              ...(canStart
                ? [
                    {
                      label:
                        listed > 0
                          ? `Ask ${agentLabel(startAgent)} something`
                          : "Start a conversation",
                      icon: <MessageSquarePlus />,
                      pending: startingAgentId === startAgent.agentId,
                      disabled: startingAgentId !== null,
                      onSelect: () => {
                        void startConversation(startAgent.agentId);
                      },
                    },
                  ]
                : canCreateAgent
                  ? [
                      {
                        label: "New Agent",
                        icon: <Plus />,
                        onSelect: () => {
                          openCreation("agent");
                        },
                      },
                    ]
                  : []),
              ...(desktop || listed === 0
                ? []
                : [
                    {
                      label: "Open the conversation list",
                      icon: <PanelLeftOpen />,
                      onSelect: openNavigationSheet,
                    },
                  ]),
            ]}
          />
        )}
        {opensItself ? <PaneLoading over /> : null}
      </section>
      {besideConversation === null ? null : (
        <section
          className="inbox-conversation-shell flex min-h-0 min-w-0 flex-1 flex-col border-l border-base-300"
          aria-label="Beside conversation"
          data-inbox-beside
        >
          <Conversation
            open={besideConversation}
            connection={connection}
            commands={besideRuntime}
            renderConversation={services.renderConversation}
            composeDraft={null}
            onPrefilled={() => undefined}
            onForked={(sessionId) => {
              besideOpener?.select(besideConversation.agentId, sessionId);
            }}
            onOpen={openBeside}
            models={appContext?.setup?.models}
            label="Beside conversation"
            agentName={agentById.get(besideConversation.agentId)?.name}
          />
        </section>
      )}
    </main>
  );
}
