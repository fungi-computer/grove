import { sessionKey } from "./inbox-identity.js";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { measureElement, useVirtualizer } from "@tanstack/react-virtual";
import type { AppAgent } from "@fungi.computer/agar/agents";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { UndoAction } from "@fungi.computer/caps/components/undo-action";
import { Ellipsis, Trash2 } from "lucide-react";
import { ActionRow } from "@fungi.computer/caps/components/action-row";
import { DataListHeading } from "@fungi.computer/caps/components/data-list";
import { ReloadChat } from "./conversation-failure.js";
import { RowsSkeleton } from "./pane-loading.js";
import { Status } from "@fungi.computer/caps/components/status";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@fungi.computer/caps/components/tooltip";
import { Sigil } from "@fungi.computer/sigils";
import type { WebsiteInboxRow } from "./website-conversations.js";
import {
  agentLabel,
  inboxShelves,
  inboxStatusCopy,
  listedInboxRows,
  isInPlay,
  orderInbox,
  unknownRowsCopy,
  type InboxRow,
  type InboxUnavailableRow,
  type InboxView,
  type InboxPlacement,
} from "./inbox-model.js";
import type { PendingSelection } from "@fungi.computer/parakeet/conversation-opening";

/**
 * One visitor's conversation: who wrote, then on which website. The address
 * is shown whole where it fits; cut off, or hidden in a narrow list, it is in
 * the row's tooltip.
 */
function WebsiteRow({
  website,
  selected,
  onSelect,
}: {
  website: WebsiteInboxRow;
  selected: boolean;
  onSelect: (row: WebsiteInboxRow) => void;
}) {
  const site = useRef<HTMLSpanElement>(null);
  const [named, setNamed] = useState(false);
  const { conversation, siteLabel } = website;
  return (
    <Tooltip
      className="w-full"
      // Beside the list: above, it would cover the next visitor's row.
      side="right"
      open={named}
      onOpenChange={(next) => {
        const shown = site.current;
        setNamed(
          next &&
            // A narrow list hides the address, so it measures as nothing.
            (shown === null ||
              shown.clientWidth === 0 ||
              shown.scrollWidth > shown.clientWidth),
        );
      }}
    >
      <TooltipTrigger asChild>
        <span className="flex w-full min-w-0">
          <ActionRow
            appearance="plain"
            density="compact"
            className={`inbox-row inbox-website-row${selected ? " is-selected bg-base-300" : ""}`}
            data-testid="inbox-website-row"
            data-session-id={conversation.sessionId}
            label={conversation.label || "Website visitor"}
            description={
              <span className="flex min-w-0 items-baseline gap-1">
                <span className="flex shrink-0 self-center">
                  <Sigil name="internet" size={14} />
                </span>
                <span ref={site} className="min-w-0 truncate">
                  {siteLabel}
                </span>
              </span>
            }
            trailing={
              conversation.held ? (
                <span className="text-xs">
                  {conversation.heldByYou
                    ? "You're replying"
                    : "With a teammate"}
                </span>
              ) : conversation.needsYou ? (
                <Status
                  size="compact"
                  tone="accent"
                  title={conversation.needsYou.reason}
                />
              ) : null
            }
            onClick={() => {
              onSelect(website);
            }}
            variant="ghost"
          />
        </span>
      </TooltipTrigger>
      <TooltipContent className="break-all">{siteLabel}</TooltipContent>
    </Tooltip>
  );
}

type Row =
  | { kind: "heading"; key: string; title: string }
  | {
      kind: "session";
      key: string;
      shelf: string;
      session: InboxView["settled"][number];
    }
  | { kind: "unavailable"; key: string; session: InboxUnavailableRow }
  | { kind: "website"; key: string; website: WebsiteInboxRow }
  | { kind: "unknown"; key: string; count: number }
  | { kind: "hint"; key: string; loading: boolean };

function flatten(
  view: InboxView,
  placements: readonly InboxPlacement[],
  websites: readonly WebsiteInboxRow[],
  loading: boolean,
  failed: boolean,
  showEmptyState: boolean,
): Row[] {
  const rows: Row[] = [];
  const live = listedInboxRows(view);
  const byKey = new Map(
    live.map((row) => [sessionKey(row.agentId, row.sessionId), row]),
  );
  for (const title of inboxShelves) {
    const sessions = placements.flatMap((entry) => {
      const row = byKey.get(entry.key);
      // A failed conversation needs the member, so it never sits in Ready.
      const shelf = row?.state === "errored" ? "Needs you" : entry.shelf;
      return row === undefined || shelf !== title ? [] : [row];
    });
    if (sessions.length === 0) continue;
    rows.push({
      kind: "heading",
      key: title,
      title,
    });
    for (const session of sessions)
      rows.push({
        kind: "session",
        key: sessionKey(session.agentId, session.sessionId),
        shelf: title,
        session,
      });
  }
  if (view.unavailable.length > 0) {
    rows.push({
      kind: "heading",
      key: "Unavailable",
      title: "Unavailable",
    });
    for (const session of view.unavailable)
      rows.push({
        kind: "unavailable",
        key: sessionKey(session.agentId, session.sessionId),
        session,
      });
  }
  if (websites.length > 0) {
    rows.push({
      kind: "heading",
      key: "Websites",
      title: "Websites",
    });
    for (const website of websites)
      rows.push({
        kind: "website",
        key: `website:${website.bindingId}:${website.conversation.sessionId}`,
        website,
      });
  }
  if (view.unknownRows > 0)
    rows.push({ kind: "unknown", key: "unknown", count: view.unknownRows });
  if (rows.length === 0 && !failed && (loading || showEmptyState))
    rows.push({ kind: "hint", key: loading ? "loading" : "empty", loading });
  return rows;
}

export function InboxList({
  viewport,
  view,
  agents,
  agentFilterId,
  loading,
  failed,
  showEmptyState,
  scope,
  pendingSelection,
  selectedAgentId,
  selectedSessionId,
  onSelect,
  onDelete,
  deleting,
  websites,
  selectedWebsite,
  onSelectWebsite,
  awaitingApproval,
}: {
  viewport: RefObject<HTMLDivElement>;
  view: InboxView;
  agents: ReadonlyMap<string, AppAgent>;
  agentFilterId: string | null;
  loading: boolean;
  failed: boolean;
  showEmptyState: boolean;
  scope: "conversations" | "websites";
  pendingSelection: PendingSelection | null;
  selectedAgentId: string | null;
  selectedSessionId: string | null;
  onSelect: (agentId: string, sessionId: string) => void;
  onDelete?: (agentId: string, sessionId: string) => void;
  deleting?: PendingSelection | null;
  websites: readonly WebsiteInboxRow[];
  selectedWebsite: WebsiteInboxRow | undefined;
  onSelectWebsite: (row: WebsiteInboxRow) => void;
  /** Conversations with an approval parked for a person, by `sessionKey`. */
  awaitingApproval: ReadonlySet<string>;
}) {
  const showAgent = agentFilterId === null;
  const openKey =
    selectedAgentId !== null && selectedSessionId !== null
      ? sessionKey(selectedAgentId, selectedSessionId)
      : null;
  const [pointerInside, setPointerInside] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const held = pointerInside || focusInside;
  const [reopened, setReopened] = useState(0);
  const [previous, setPrevious] = useState<{
    placements: readonly InboxPlacement[] | null;
    openKey: string | null;
    reopened: number;
  }>({ placements: null, openKey, reopened });
  const placements = useMemo(
    () =>
      orderInbox(previous.placements, [...view.active, ...view.settled], {
        // A newly opened row takes its shelf from the Session baseline. Its
        // slot stays pinned only after that opening reorder has completed.
        openKey: previous.openKey === openKey ? openKey : null,
        held,
        reorder: previous.openKey !== openKey || previous.reopened !== reopened,
      }),
    [previous, view, openKey, held, reopened],
  );
  useEffect(() => {
    if (
      !held &&
      (previous.placements !== placements ||
        previous.openKey !== openKey ||
        previous.reopened !== reopened)
    )
      setPrevious({ placements, openKey, reopened });
  }, [held, previous, placements, openKey, reopened]);
  useEffect(() => {
    const element = viewport.current;
    if (element === null) return;
    let visible = element.clientWidth > 0 && element.clientHeight > 0;
    const observer =
      "ResizeObserver" in globalThis
        ? new ResizeObserver(([entry]) => {
            const next =
              entry.contentRect.width > 0 && entry.contentRect.height > 0;
            if (next && !visible) setReopened((value) => value + 1);
            visible = next;
          })
        : undefined;
    observer?.observe(element);
    const onVisible = () => {
      if (document.visibilityState === "visible")
        setReopened((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [viewport]);
  // Refresh status describes the transport, not missing rows. Once this list
  // has an owner result (even empty), keep that presentation during refreshes.
  const [loaded, setLoaded] = useState(false);
  const rows = useMemo(
    () =>
      flatten(
        view,
        placements,
        websites,
        loading && !loaded,
        failed,
        showEmptyState,
      ),
    [view, placements, websites, loading, loaded, failed, showEmptyState],
  );
  useEffect(() => {
    if ((!loading && !failed) || rows.some((row) => row.kind !== "hint"))
      setLoaded(true);
  }, [loading, failed, rows]);
  const getItemKey = useCallback(
    (index: number) => rows[index]?.key ?? index,
    [rows],
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => viewport.current,
    getItemKey,
    estimateSize: (index) => (rows[index]?.kind === "heading" ? 24 : 40),
    // A collapsed rail or phone sheet has no layout. Keep its measured rows
    // instead of caching zero heights for rows that cannot be remeasured.
    measureElement: (element, entry, instance) => {
      const size = measureElement(element, entry, instance);
      if (size > 0) return size;
      return (
        measureElement(element, undefined, instance) ||
        instance.options.estimateSize(instance.indexFromElement(element))
      );
    },
    initialRect: { width: 320, height: 800 },
    overscan: 5,
    useFlushSync: false,
  });
  // Shelf changes place rows directly. A cross-shelf FLIP passes row text
  // through its neighbours and headings, even when the logical slots are unique.
  return (
    <div
      className="inbox-list px-1 pb-1"
      onPointerEnter={() => {
        setPointerInside(true);
      }}
      onPointerLeave={() => {
        setPointerInside(false);
      }}
      onFocusCapture={() => {
        setFocusInside(true);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocusInside(false);
      }}
    >
      <div
        style={{
          height: virtualizer.getTotalSize(),
          position: "relative",
          width: "100%",
        }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          const session =
            row.kind === "session" || row.kind === "unavailable"
              ? row.session
              : null;
          const agent = session ? agents.get(session.agentId) : undefined;
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              data-inbox-shelf={
                row.kind === "session"
                  ? row.shelf
                  : row.kind === "unavailable"
                    ? "Unavailable"
                    : undefined
              }
              className={row.kind === "heading" ? "inbox-shelf" : "inbox-item"}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${String(item.start)}px)`,
                // Every heading carries its 4px lead, the first in place of
                // the list's top padding, so a heading keeps one measured
                // height when a shelf above it appears or leaves.
                paddingTop: row.kind === "heading" || item.index === 0 ? 4 : 0,
              }}
            >
              {row.kind === "heading" ? (
                <DataListHeading style={{ paddingBottom: 0 }}>
                  {row.title}
                </DataListHeading>
              ) : row.kind === "hint" ? (
                row.loading ? (
                  <RowsSkeleton />
                ) : (
                  <EmptyState
                    variant="quiet"
                    headingLevel={3}
                    title={
                      scope === "websites"
                        ? "No website chats yet"
                        : "No conversations"
                    }
                    description={
                      scope === "websites"
                        ? null
                        : "Conversations you start with Agents appear here."
                    }
                  />
                )
              ) : row.kind === "unknown" ? (
                <div
                  className="flex items-center gap-2 px-2 text-xs"
                  data-testid="inbox-unknown-rows"
                >
                  <span className="min-w-0 flex-1">
                    {unknownRowsCopy(row.count)} Reload to see{" "}
                    {row.count === 1 ? "it" : "them"}.
                  </span>
                  <ReloadChat />
                </div>
              ) : row.kind === "website" ? (
                <WebsiteRow
                  website={row.website}
                  selected={
                    selectedWebsite?.bindingId === row.website.bindingId &&
                    selectedWebsite.conversation.sessionId ===
                      row.website.conversation.sessionId
                  }
                  onSelect={onSelectWebsite}
                />
              ) : row.kind === "unavailable" ? (
                agent ? (
                  <UnavailableSessionRow
                    agent={agent}
                    row={row.session}
                    showAgent={showAgent}
                  />
                ) : null
              ) : agent ? (
                <SessionRow
                  agent={agent}
                  showAgent={showAgent}
                  session={row.session}
                  attention={row.session.unseen}
                  awaitingApproval={awaitingApproval.has(
                    sessionKey(row.session.agentId, row.session.sessionId),
                  )}
                  pending={
                    pendingSelection?.agentId === row.session.agentId &&
                    pendingSelection.sessionId === row.session.sessionId
                  }
                  selected={
                    selectedAgentId === row.session.agentId &&
                    selectedSessionId === row.session.sessionId
                  }
                  onDelete={
                    onDelete &&
                    agent.sessionOperations.includes("agent.manage") &&
                    agent.undeletableSessionIds?.includes(
                      row.session.sessionId,
                    ) !== true
                      ? () => {
                          onDelete(row.session.agentId, row.session.sessionId);
                        }
                      : undefined
                  }
                  deleting={
                    deleting?.agentId === row.session.agentId &&
                    deleting.sessionId === row.session.sessionId
                  }
                  onSelect={() => {
                    onSelect(row.session.agentId, row.session.sessionId);
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SessionRow({
  agent,
  showAgent,
  session,
  attention,
  awaitingApproval,
  pending,
  selected,
  onSelect,
  onDelete,
  deleting,
}: {
  agent: AppAgent;
  showAgent: boolean;
  session: InboxRow;
  attention: boolean;
  awaitingApproval: boolean;
  pending: boolean;
  selected: boolean;
  onSelect: () => void;
  onDelete?: () => void;
  deleting: boolean;
}): React.JSX.Element {
  const inPlay = isInPlay(session.state);
  const errored = session.state === "errored";
  const unknown = session.state === "unknown";
  // Live state is a quiet bead; the label lives in the row's accessible name.
  const activity = (
    <span className="inbox-row-activity inline-grid min-w-0 grid-cols-[1rem_minmax(0,7ch)] items-center gap-1.5 text-[0.6875rem]">
      <span className="inbox-row-status flex items-center justify-center">
        {pending || inPlay || errored || unknown ? (
          <span className="sr-only">
            {pending ? "Opening" : inboxStatusCopy[session.state]}
          </span>
        ) : null}
        {pending || inPlay ? (
          <Status
            size="compact"
            title={pending ? "Opening" : inboxStatusCopy[session.state]}
            motion={session.state === "running" || pending ? "pulse" : "none"}
            tone={
              pending
                ? "neutral"
                : session.state === "needs_you"
                  ? "accent"
                  : "info"
            }
          />
        ) : errored ? (
          <Status size="compact" title={inboxStatusCopy.errored} tone="error" />
        ) : unknown ? (
          <Status
            size="compact"
            title={inboxStatusCopy.unknown}
            tone="neutral"
          />
        ) : awaitingApproval ? (
          <Status
            size="compact"
            title="Waiting for your approval"
            tone="accent"
          />
        ) : attention ? (
          <Status
            size="compact"
            title="Finished since your last visit"
            tone="neutral"
          />
        ) : null}
      </span>
      <time
        className="inbox-row-age min-w-0 truncate text-right tabular-nums text-(--stipe-fg-muted)"
        dateTime={new Date(session.lastActivityAt).toISOString()}
      >
        {formatAge(session.lastActivityAt)}
      </time>
    </span>
  );
  return (
    <div className="inbox-session group flex min-w-0 items-center">
      <ActionRow
        aria-current={selected ? "page" : undefined}
        aria-label={`${session.title || "New conversation"} — ${agentLabel(agent)}${attention ? " — Finished since your last visit" : ""}${awaitingApproval ? " — Waiting for your approval" : ""}${session.ready ? " — Ready" : inPlay || errored || unknown ? ` — ${inboxStatusCopy[session.state]}` : ""}`}
        aria-busy={pending || undefined}
        appearance="plain"
        className={`inbox-row min-w-0 flex-1${selected ? " is-selected bg-base-300" : ""}`}
        data-attention={attention ? "true" : "false"}
        data-pending={pending ? "true" : "false"}
        data-session-id={session.sessionId}
        data-status={session.state}
        data-testid="inbox-session-row"
        density="compact"
        description={showAgent ? agentLabel(agent) : undefined}
        label={session.title || "New conversation"}
        onClick={onSelect}
        trailing={activity}
        variant="ghost"
      />
      {onDelete ? (
        <DeleteConversation
          title={session.title || "New conversation"}
          disabled={inPlay || deleting}
          onDelete={onDelete}
        />
      ) : null}
    </div>
  );
}

/**
 * Deleting waits for its Undo window. On a phone a thumb scrolling the list
 * would hit a bin at the row's edge, so there it sits in the row's menu.
 */
function DeleteConversation({
  title,
  disabled,
  onDelete,
}: {
  title: string;
  disabled: boolean;
  onDelete: () => void;
}) {
  const bin = useRef<HTMLButtonElement>(null);
  return (
    <>
      <UndoAction
        ref={bin}
        aria-label={`Delete conversation ${title}`}
        title="Delete conversation"
        variant="ghost"
        size="sm"
        className="peer shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[armed]:opacity-100 @max-[899px]/grove:hidden @max-[899px]/grove:data-[armed]:inline-flex"
        armedAnnouncement={`${title} will be deleted in 5 seconds`}
        undoneAnnouncement={`${title} kept`}
        disabled={disabled}
        onCommit={onDelete}
      >
        <Trash2 aria-hidden="true" className="size-3.5" />
      </UndoAction>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="hidden shrink-0 @max-[899px]/grove:inline-flex peer-data-[armed]:hidden"
          disabled={disabled}
          render={
            <IconButton
              aria-label={`Actions for ${title}`}
              icon={<Ellipsis />}
              iconSize="sm"
              size="sm"
            />
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              bin.current?.click();
            }}
          >
            Delete conversation
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function UnavailableSessionRow({
  agent,
  row,
  showAgent,
}: {
  agent: AppAgent;
  row: InboxUnavailableRow;
  showAgent: boolean;
}): React.JSX.Element {
  return (
    <div
      className="inbox-row is-unavailable flex w-full items-center gap-2 rounded-field border-(length:--border) border-transparent px-2 text-left text-base-content"
      data-session-id={row.sessionId}
      data-testid="inbox-unavailable-row"
      aria-label={`Conversation unavailable — ${agentLabel(agent)}`}
      role="group"
    >
      <span className="inbox-row-copy flex min-w-0 flex-1 flex-col">
        <strong className="truncate text-xs leading-4 font-medium">
          Conversation unavailable
        </strong>
        <small className="truncate text-[0.6875rem] leading-3 text-(--stipe-fg-muted)">
          {showAgent ? (
            <>
              {agentLabel(agent)} <span aria-hidden="true">·</span>{" "}
            </>
          ) : null}
          This saved conversation could not be read.
        </small>
      </span>
      <span className="inbox-row-activity flex shrink-0 items-center text-[0.6875rem]">
        <span className="inbox-row-status flex items-center justify-center">
          <Status
            size="compact"
            tone="error"
            title="This saved conversation could not be read"
          />
        </span>
      </span>
    </div>
  );
}

function formatAge(timestamp: number): string {
  const delta = Math.max(0, Date.now() - timestamp);
  if (delta < 60_000) return "now";
  if (delta < 3_600_000) return `${String(Math.floor(delta / 60_000))}m`;
  if (delta < 86_400_000) return `${String(Math.floor(delta / 3_600_000))}h`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
