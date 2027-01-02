import { useCreditNoticeFacts } from "@fungi.computer/agar/react";
import type { CreditNoticeFacts } from "@fungi.computer/agar/failure";
import type { AgentModelList } from "@fungi.computer/shiitake/model-list";
import type { ModelPreference } from "@fungi.computer/session-wire/model-preference";
import almanacClient from "@fungi.computer/shiitake-extensions/almanac/client";
import {
  attachAppAgentComputer,
  messageDisplayAuthor,
} from "@fungi.computer/agar/agents";
import { selectHome } from "@fungi.computer/shiitake-extensions/home/client";
import type { OpenConversation } from "@fungi.computer/parakeet/conversation-opening";
import goalClient from "@fungi.computer/shiitake-extensions/goal/client";
import loopClient from "@fungi.computer/shiitake-extensions/loop/client";
import planClient from "@fungi.computer/shiitake-extensions/plan/client";
import questionClient from "@fungi.computer/shiitake-extensions/question/client";
import subagentsClient from "@fungi.computer/shiitake-extensions/subagents/client";

import {
  ParakeetProvider,
  ParakeetView,
  useComposer,
  useStatus,
  useTimeline,
  type ParakeetSession,
  type ParakeetToolItem,
  type ParakeetUserMessageItem,
} from "@fungi.computer/parakeet";
import type { AppRoot, AppDraft, SetupState } from "@fungi.computer/agar";
import { queryKeys } from "@fungi.computer/agar/query";
import { useQueryClient } from "@tanstack/react-query";
import type { RowV1 } from "@fungi.computer/gills";
import { connectModelLabel, openModelSetup } from "./open-model-setup.js";
import { openAdmissionLink, openBilling } from "./admission-link.js";
import { showConversationToast } from "./conversation-toast.js";
import type {
  ParakeetCommandRuntime,
  ParakeetToast,
  ParakeetDraftIdentity,
  UnsentPrompt,
} from "@fungi.computer/parakeet/headless";
import {
  useRestoreUnsentPrompts,
  useUnsentPrompts,
} from "@fungi.computer/parakeet/headless";
import { FileResultAction } from "./file-result-action.js";
import {
  claimsCollectedPictures,
  claimsPrintsPanel,
  ImageResultCard,
  SavedMediaCard,
} from "./image-result-card.js";
import { ApprovalOwners } from "./approval-owners.js";
import { PageCards } from "./page-card.js";
import { GameShareCard, gameShareDisplayText } from "./game-share-card.js";
import {
  ReportChatActivity,
  type ChatOpening,
} from "./report-chat-activity.js";
import "@fungi.computer/stipe/fonts-mono.css";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  Suspense,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useDraftMirror } from "./draft-mirror-provider.js";
import { lazyGroveModule, ModuleLoadBoundary } from "./lost-module.js";

const DraftStatusToast = lazyGroveModule(async () => {
  const module = await import("./draft-conflict-toast.js");
  return module.DraftStatusToast;
});

// The same Session footer entries the TUI mounts (apps/tui/src/cli.tsx).
const sessionClients = [
  goalClient,
  loopClient,
  almanacClient,
  planClient,
  questionClient,
  subagentsClient,
];

/** Attach under current owner authority, then select Home for the captured Session.
 * Later turns use the new Home; a live turn keeps its captured ports.
 */
export async function selectAgentComputer(
  app: AppRoot,
  target: OpenConversation,
  computerId: string,
  requestId: string,
): Promise<void> {
  const computer = await attachAppAgentComputer(app.capabilities, {
    agentId: target.agentId,
    computerId,
    requestId,
  });
  await selectHome(target.session, computer.name);
}

const renderAssistantAttachment = (reply: string) => (
  <GameShareCard reply={reply} />
);

/**
 * Text handed to the composer goes under what the person typed. Text an earlier
 * hand-over put there, still unchanged, is replaced.
 */
function withPrefill(
  draft: string,
  prefill: string,
  handedOver: string | null,
): string {
  if (draft === "" || draft === prefill || draft === handedOver) return prefill;
  return prefill === "" ? draft : `${draft}\n\n${prefill}`;
}

function ComposeDraft({
  prefill,
  onPrefilled,
  onReady,
  identity,
  children,
  loading,
  connection,
}: {
  identity: ParakeetDraftIdentity;
  children: ReactNode;
  loading?: ReactNode;
  connection: AppRoot | null;
  prefill: Readonly<{
    requestId: string;
    text: string;
  }> | null;
  onPrefilled: () => void;
  onReady?: (() => void) | undefined;
}) {
  const composer = useComposer();
  const timeline = useTimeline();
  const mirror = useDraftMirror();
  const box = useRef<HTMLDivElement>(null);
  const drafts = useRef<() => readonly AppDraft[]>(() => []);
  // Pending/failed tail prompts come from this composer's local admissions;
  // confirmed/accepted/owner-queued input and received history are not drafts.
  // What storage acknowledged says so, and then holds no window.
  drafts.current = () => {
    const field =
      box.current?.querySelector("textarea[data-composer-input]") ?? null;
    const saved = mirror?.stored(identity, composer.draft) === true;
    return [
      ...(composer.draft === "" && !saved
        ? []
        : [
            {
              title: "Unsent message",
              text: composer.draft,
              stored: saved ? { field } : undefined,
            },
          ]),
      ...timeline.tail.flatMap((item) =>
        item.kind === "user_message" &&
        (item.status === "pending" || item.status === "failed") &&
        item.text !== ""
          ? [
              {
                title: "Message without confirmation",
                text: item.text,
                stored:
                  mirror?.storedUnsent(identity, item.text) === true
                    ? { field: null }
                    : undefined,
              },
            ]
          : [],
      ),
    ];
  };
  useEffect(
    () => connection?.window.onRecoverUnsavedText(() => drafts.current()),
    [connection],
  );
  const unsent = useUnsentPrompts();
  const restoreUnsent = useRestoreUnsentPrompts();
  // Only text is saved: an attached image lives in this window alone.
  const hasImages = useRef(false);
  hasImages.current =
    (composer.images?.length ?? 0) > 0 ||
    unsent.some(({ images }) => images > 0);
  useEffect(() => mirror?.hold(() => hasImages.current), [mirror]);
  // Saved messages stay saved until each is back in the queue or the box.
  const [restoring, setRestoring] = useState<readonly UnsentPrompt[]>([]);
  const [seed, setSeed] = useState<{ mirror: typeof mirror } | null>(null);
  const seeded = seed !== null && seed.mirror === mirror;
  // The last text handed over, by its request.
  const handled = useRef<typeof prefill>(null);
  const { agentId, sessionId } = identity;
  useEffect(
    () => mirror?.attach({ agentId, sessionId }),
    [agentId, mirror, sessionId],
  );
  useLayoutEffect(() => {
    const incoming =
      prefill?.requestId === handled.current?.requestId ? null : prefill;
    const fill = (draft: string) =>
      incoming === null
        ? draft
        : withPrefill(draft, incoming.text, handled.current?.text ?? null);
    if (mirror === null || (mirror !== undefined && !mirror.ready)) return;
    if (!seeded) {
      const saved = mirror?.unsent(identity) ?? [];
      const draft = mirror?.text(identity, composer.draft) ?? composer.draft;
      const text = fill(draft);
      composer.setDraft(text);
      mirror?.stage(identity, text, saved);
      setRestoring(saved);
      if (saved.length > 0)
        void restoreUnsent(saved).then(() => {
          setRestoring([]);
        });
      setSeed({ mirror });
      if (incoming !== null) {
        handled.current = incoming;
        onPrefilled();
      }
      onReady?.();
      return;
    }
    if (incoming === null) return;
    composer.setDraft(fill(composer.draft));
    handled.current = incoming;
    onPrefilled();
  }, [
    composer.draft,
    composer.setDraft,
    identity,
    mirror,
    mirror?.ready,
    onPrefilled,
    onReady,
    prefill,
    restoreUnsent,
    seeded,
  ]);
  useEffect(() => {
    if (!seeded) return;
    const queued = new Set(unsent.map(({ requestId }) => requestId));
    mirror?.stage(identity, composer.draft, [
      ...restoring.filter(({ requestId }) => !queued.has(requestId)),
      ...unsent,
    ]);
  }, [composer.draft, identity, mirror, restoring, seeded, unsent]);
  if (!seeded) return loading ?? null;
  // Saving and restoring are silent. Only trouble the person must know about
  // (a failed save, or another device's edit) shows, as one toast.
  const trouble =
    mirror !== null &&
    mirror !== undefined &&
    (mirror.conflicted(identity) ||
      (mirror.saveFailed() &&
        !mirror.hasConflicts() &&
        !mirror.awaitingUpdate()));
  return (
    <div ref={box} className="h-full min-h-0">
      {children}
      {trouble ? (
        <ModuleLoadBoundary>
          <Suspense fallback={null}>
            <DraftStatusToast
              mirror={mirror}
              identity={identity}
              onUseOther={composer.setDraft}
            />
          </Suspense>
        </ModuleLoadBoundary>
      ) : null}
    </div>
  );
}

/**
 * What the host knows, so the conversation can speak plainly before a run
 * fails. `unknown` is a host that can't say (the Hub, which can't tell whether
 * credit will cover a message): the chat then claims nothing up front, and
 * offers to connect a model once a message was refused.
 */
export function hostFactsFor(
  models: SetupState | undefined,
  host: Readonly<{
    ui: Pick<AppRoot["ui"], "openSetup" | "openTeamBilling" | "notify">;
    context: AppRoot["context"];
  }> | null,
  creditNotice?: CreditNoticeFacts,
  refreshCreditNotice?: () => void,
) {
  const ui = host?.ui ?? null;
  const connectModel =
    host === null
      ? undefined
      : () =>
          openModelSetup(host).catch((cause: unknown) => {
            console.error("Grove model setup notice failed", cause);
            return false;
          });
  return {
    connectModel,
    creditNotice,
    addCredit:
      ui === null || creditNotice?.canAddCredit !== true
        ? undefined
        : () => {
            openBilling(ui, refreshCreditNotice);
          },
    modelSetup:
      models === undefined || models === "unknown"
        ? undefined
        : {
            state: models,
            fix: {
              label: connectModelLabel,
              onSelect: () => {
                void connectModel?.();
              },
            },
          },
  };
}

/**
 * Before any model has replied, the composer names what this Agent would run.
 * Reading that acquires a model, so only a chat with no reply and no saved
 * choice asks. A refused read (no credit yet) leaves the plain "Model" button.
 */
function DefaultModel({
  read,
  chosen,
  onModel,
}: Readonly<{
  read: () => Promise<ModelPreference | null>;
  chosen: boolean;
  onModel: (model: ModelPreference | undefined) => void;
}>) {
  const { observation } = useStatus();
  const { model } = useTimeline();
  const needed =
    !chosen && observation.status === "live" && model === undefined;
  useEffect(() => {
    if (!needed) return;
    let current = true;
    read().then(
      (effective) => {
        if (current) onModel(effective ?? undefined);
      },
      (cause: unknown) => {
        console.error("Grove could not read the default model", cause);
      },
    );
    return () => {
      current = false;
      onModel(undefined);
    };
  }, [needed, read, onModel]);
  return null;
}

export function ParakeetConversation({
  session,
  readDefaultModel,
  effectiveModel,
  offeredModels,
  chooseModel,
  draftIdentity,
  connection,
  commands,
  prefill = null,
  onPrefilled = () => undefined,
  onReady,
  onOpen,
  models,
  autoFocus,
  focusRequest,
  agentName,
  loading,
  reportsActivity,
}: {
  session: ParakeetSession;
  /** What this Agent would run here without a saved choice. */
  readDefaultModel?: (() => Promise<ModelPreference | null>) | undefined;
  effectiveModel?: ModelPreference | null | undefined;
  /** The models this Agent may use, so the composer names one as the picker does. */
  offeredModels?: AgentModelList | undefined;
  /** Saves another model for this conversation; a refusal can then offer one. */
  chooseModel?: ((model: ModelPreference) => Promise<void>) | undefined;
  loading?: ReactNode;
  draftIdentity: ParakeetDraftIdentity;
  connection: AppRoot | null;
  commands: ParakeetCommandRuntime;
  /** Text for the composer, handed over once per `requestId`. */
  prefill?: Readonly<{
    requestId: string;
    text: string;
  }> | null;
  onPrefilled?: () => void;
  onReady?: (() => void) | undefined;
  /** Open a footer row's conversation; Grove shows it beside this one. */
  onOpen?: ((target: NonNullable<RowV1["open"]>) => void) | undefined;
  /** Whether the host has a model connected; absent when it does not say. */
  models?: SetupState | undefined;
  /** Focus the composer on open, so the person can just type. */
  autoFocus?: boolean | undefined;
  /** A new value moves the caret into the composer again, even when open. */
  focusRequest?: string | undefined;
  /** The Agent's live name, so the composer says "Message <name>…". */
  agentName?: string | undefined;
  /** Set on the pane whose turns the host's chrome shows. */
  reportsActivity?: ChatOpening | undefined;
}): React.JSX.Element {
  const ui = connection?.ui ?? null;
  const capabilities = connection?.capabilities;
  // The Session in which the view shows an open question or approval.
  const [waitingOn, setWaitingOn] = useState<string | null>(null);
  const [defaultModel, setDefaultModel] = useState<{
    session: ParakeetSession;
    model: ModelPreference | undefined;
  }>();
  const onWaitingChange = useCallback(
    (waiting: boolean) => {
      setWaitingOn(waiting ? draftIdentity.sessionId : null);
    },
    [draftIdentity.sessionId],
  );
  const onDefaultModel = useCallback(
    (model: ModelPreference | undefined) => {
      setDefaultModel({ session, model });
    },
    [session],
  );
  const { facts: creditNotice, refresh: refreshCreditNotice } =
    useCreditNoticeFacts(connection?.ui, true);
  // What the host knows, so the conversation can speak plainly before a run fails.
  const hostFacts = useMemo(
    () => ({
      ...hostFactsFor(models, connection, creditNotice, refreshCreditNotice),
      model: effectiveModel,
      defaultModel:
        defaultModel?.session === session ? defaultModel.model : undefined,
      models: offeredModels,
      chooseModel:
        chooseModel === undefined
          ? undefined
          : (model: ModelPreference) =>
              chooseModel(model).catch((cause: unknown) => {
                showConversationToast(ui, {
                  variant: "error",
                  message: "The model was not changed. Try again.",
                });
                throw cause;
              }),
    }),
    [
      models,
      connection,
      creditNotice,
      refreshCreditNotice,
      ui,
      effectiveModel,
      defaultModel,
      session,
      offeredModels,
      chooseModel,
    ],
  );
  const onLink = useCallback(
    (href: string) => openAdmissionLink(ui, href),
    [ui],
  );
  const renderToolActions = useCallback(
    (item: ParakeetToolItem) => {
      return ui ? (
        <>
          <FileResultAction item={item} ui={ui} />
          <ImageResultCard
            app={connection ?? undefined}
            item={item}
            capabilities={capabilities}
            ui={ui}
          />
          <PageCards item={item} capabilities={capabilities} ui={ui} />
        </>
      ) : null;
    },
    [ui, capabilities, connection],
  );
  const renderUserAttachment = useCallback(
    (item: ParakeetUserMessageItem) =>
      ui && item.media ? (
        <SavedMediaCard
          app={connection ?? undefined}
          media={item.media}
          capabilities={capabilities}
          ui={ui}
        />
      ) : null,
    [ui, capabilities, connection],
  );
  const claimsToolMedia = useCallback(
    (item: ParakeetToolItem) =>
      claimsCollectedPictures(item) ||
      (capabilities !== undefined && claimsPrintsPanel(item)),
    [capabilities],
  );
  // The Agent can rename itself mid-conversation; the header and lists read its
  // name from the shared directory Query, so refresh that now.
  const queryClient = useQueryClient();
  const onAgentRenamed = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.of(connection, "agents"),
    });
  }, [connection, queryClient]);
  const onToast = useCallback(
    (toast: ParakeetToast) => {
      showConversationToast(ui, toast);
    },
    [ui],
  );
  return (
    <ParakeetProvider
      session={session}
      draftIdentity={draftIdentity}
      clients={sessionClients}
      authorOf={messageDisplayAuthor}
      onToast={onToast}
    >
      {readDefaultModel === undefined ? null : (
        <DefaultModel
          read={readDefaultModel}
          chosen={effectiveModel !== undefined}
          onModel={onDefaultModel}
        />
      )}
      <ComposeDraft
        key={JSON.stringify([draftIdentity.agentId, draftIdentity.sessionId])}
        identity={draftIdentity}
        connection={connection}
        prefill={prefill ?? null}
        loading={loading}
        onPrefilled={onPrefilled}
        onReady={onReady}
      >
        {reportsActivity && ui ? (
          <ReportChatActivity
            ui={ui}
            agentId={draftIdentity.agentId}
            sessionId={draftIdentity.sessionId}
            waitingOnYou={waitingOn === draftIdentity.sessionId}
            opening={reportsActivity}
          />
        ) : null}
        <ApprovalOwners
          key={draftIdentity.sessionId}
          ui={ui ?? undefined}
          capabilities={capabilities}
          agentId={draftIdentity.agentId}
          sessionId={draftIdentity.sessionId}
        >
          <ParakeetView
            hideSoleAuthor
            onLink={onLink}
            onOpen={onOpen}
            hostFacts={hostFacts}
            autoFocus={autoFocus}
            focusRequest={focusRequest}
            placeholder={
              agentName === undefined || agentName === ""
                ? undefined
                : `Message ${agentName}…`
            }
            composerActionVariant="outline"
            commands={commands}
            renderAssistantAttachment={renderAssistantAttachment}
            formatAssistantText={gameShareDisplayText}
            renderToolActions={renderToolActions}
            renderUserAttachment={renderUserAttachment}
            claimsToolMedia={claimsToolMedia}
            onAgentRenamed={onAgentRenamed}
            onWaitingChange={reportsActivity ? onWaitingChange : undefined}
          />
        </ApprovalOwners>
      </ComposeDraft>
    </ParakeetProvider>
  );
}
