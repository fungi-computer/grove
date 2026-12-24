import { sessionKey } from "./inbox-identity.js";
import type { AppAgent } from "@fungi.computer/agar/agents";
import type {
  LaterMemberInboxItem,
  LaterMemberInboxSession,
} from "@fungi.computer/agar/inbox";
import type { ParakeetOwnerViewState } from "@fungi.computer/parakeet/headless";

/** One Session row of the member inbox, with the member's last visit. */
export type InboxSessionRecord = LaterMemberInboxSession;

export type InboxSession = Extract<InboxSessionRecord, { title: string }>;

/** What a row says it is doing; "unknown" is a state of a later host. */
type InboxState = InboxSession["state"];

/** Status copy shared by the full Inbox and its compact Gill. */
export const inboxStatusCopy = {
  needs_you: "Waiting for you",
  running: "Working",
  errored: "Failed",
  done: "Done",
  unknown: "Unknown",
} satisfies Record<InboxSession["state"], string>;

export type InboxShelf = "active" | "settled";

/**
 * Presentation tier, ranked first to last: waiting on a person, errored and
 * unseen, running, then everything recent.
 */
export type InboxTier = "needs_you" | "errored_unseen" | "running" | "recent";

const tierRank = {
  needs_you: 0,
  errored_unseen: 1,
  running: 2,
  recent: 3,
} satisfies Record<InboxTier, number>;

export type InboxRow = InboxSession & {
  /** A run settled after the member last visited, or was never visited. */
  unseen: boolean;
  /** No run has settled yet; this Session is ready for its first message. */
  ready: boolean;
  tier: InboxTier;
  shelf: InboxShelf;
};

/** A saved Session its owner could not read; shown as its own row error. */
export type InboxUnavailableRow = Readonly<{
  agentId: string;
  sessionId: string;
}>;

export type InboxView = Readonly<{
  active: readonly InboxRow[];
  settled: readonly InboxRow[];
  unavailable: readonly InboxUnavailableRow[];
  /** Rows of a kind this Grove does not know, whichever Agent they belong to. */
  unknownRows: number;
}>;

/**
 * Whether the owner still has work for the Session or waits on a person.
 * Errored and done are settled; the owner decides which.
 */
export function isInPlay(state: InboxSession["state"]): boolean {
  return state === "running" || state === "needs_you";
}

/**
 * Unread is settlement after the last visit. A settled Session the member has
 * never visited is unseen; conversation activity alone never is.
 */
export function isUnseen(
  settledAt: number | undefined,
  visitedAt: number | undefined,
): boolean {
  return (
    settledAt !== undefined &&
    (visitedAt === undefined || settledAt > visitedAt)
  );
}

function tierOf(state: InboxState, unseen: boolean): InboxTier {
  switch (state) {
    case "needs_you":
      return "needs_you";
    case "running":
      return "running";
    case "errored":
      return unseen ? "errored_unseen" : "recent";
    case "done":
    case "unknown":
      return "recent";
  }
}

/** Rank by settlement, falling back to creation, with stable identity ties. */
function compareInboxRows(a: InboxRow, b: InboxRow): number {
  return (
    tierRank[a.tier] - tierRank[b.tier] ||
    (b.settledAt ?? b.createdAt) - (a.settledAt ?? a.createdAt) ||
    a.agentId.localeCompare(b.agentId) ||
    a.sessionId.localeCompare(b.sessionId)
  );
}

/** The headings of the list, in order. "Other" claims nothing about its rows. */
export const inboxShelves = [
  "Needs you",
  "Working",
  "Ready",
  "Finished",
  "Other",
] as const;

/** A row's held placement is separate from its live status and unread bead. */
export type InboxPlacement = Readonly<{
  key: string;
  shelf: (typeof inboxShelves)[number];
  attention: string | null;
}>;

function inboxListShelf(row: InboxRow): InboxPlacement["shelf"] {
  if (row.tier === "running") return "Working";
  if (row.shelf === "active") return "Needs you";
  if (row.state === "unknown") return "Other";
  return row.ready ? "Ready" : "Finished";
}

function placement(row: InboxRow): InboxPlacement {
  return {
    key: sessionKey(row.agentId, row.sessionId),
    shelf: inboxListShelf(row),
    attention:
      row.tier === "needs_you" || row.tier === "errored_unseen"
        ? `${row.tier}:${String(row.settledAt ?? row.createdAt)}`
        : null,
  };
}

/**
 * Preserve scan order between explicit reorder points. Only a new row or a
 * foreign Session gaining attention lifts; the open Session reserves its slot.
 * Any row whose work ended leaves "Working".
 * Hands-on holds retain the last attention facts so deferred moves are not lost.
 */
export function orderInbox(
  previous: readonly InboxPlacement[] | null,
  rows: readonly InboxRow[],
  context: Readonly<{
    openKey: string | null;
    reorder: boolean;
    held: boolean;
  }>,
): readonly InboxPlacement[] {
  const live = new Map(
    rows.map((row) => [sessionKey(row.agentId, row.sessionId), row]),
  );
  // An empty list has no slots to keep steady under the pointer, so its first
  // rows (for instance after a failed read is retried) always appear.
  if (previous !== null && previous.length > 0 && context.held) return previous;
  const ranked = [...rows].sort(
    (a, b) =>
      (b.settledAt ?? b.createdAt) - (a.settledAt ?? a.createdAt) ||
      a.agentId.localeCompare(b.agentId) ||
      a.sessionId.localeCompare(b.sessionId),
  );
  // A steady place may be out of order, but "Working" would be untrue.
  const settled = (entry: InboxPlacement): boolean =>
    entry.shelf === "Working" && live.get(entry.key)?.tier !== "running";
  const prior = new Map(previous?.map((entry) => [entry.key, entry]));
  const lifted = ranked.map(placement).filter((entry) => {
    const old = prior.get(entry.key);
    return (
      old === undefined ||
      settled(old) ||
      (entry.key !== context.openKey &&
        entry.attention !== null &&
        entry.attention !== old.attention)
    );
  });
  const liftedKeys = new Set(lifted.map((entry) => entry.key));
  const open = prior.get(context.openKey ?? "");
  const pinned = open === undefined || settled(open) ? undefined : open;
  const pinIndex =
    pinned === undefined
      ? -1
      : (previous ?? [])
          .filter((entry) => entry.shelf === pinned.shelf)
          .findIndex((entry) => entry.key === pinned.key);
  const next = inboxShelves.flatMap((shelf) => {
    let entries: InboxPlacement[];
    if (previous === null || context.reorder) {
      entries = ranked.map(placement).filter((entry) => entry.shelf === shelf);
    } else {
      entries = [
        ...lifted.filter((entry) => entry.shelf === shelf),
        ...previous
          .filter(
            (entry) => entry.shelf === shelf && !liftedKeys.has(entry.key),
          )
          .flatMap((entry) => {
            const row = live.get(entry.key);
            return row === undefined
              ? []
              : [{ ...entry, attention: placement(row).attention }];
          }),
      ];
    }
    const pinnedRow = pinned === undefined ? undefined : live.get(pinned.key);
    if (pinned !== undefined && pinnedRow !== undefined) {
      entries = entries.filter((entry) => entry.key !== pinned.key);
      if (pinned.shelf === shelf)
        entries.splice(Math.min(pinIndex, entries.length), 0, {
          ...pinned,
          attention: placement(pinnedRow).attention,
        });
    }
    return entries;
  });
  return previous !== null &&
    next.length === previous.length &&
    next.every(
      (entry, i) =>
        entry.key === previous[i]?.key &&
        entry.shelf === previous[i]?.shelf &&
        entry.attention === previous[i]?.attention,
    )
    ? previous
    : next;
}

/** Live presentation borrowed from the currently open conversation. */
export type InboxOpenSessionState = Readonly<{
  agentId: string;
  sessionId: string;
  state: ParakeetOwnerViewState;
}>;

/**
 * The live view says what the open Session is doing; only its owner row says
 * whether a person must answer something. A turn that simply ended is done,
 * unless the owner says something this Grove does not know.
 */
function inboxState(
  view: ParakeetOwnerViewState,
  owner: InboxState,
): InboxState {
  switch (view.kind) {
    case "idle":
    case "waiting_for_you":
      return owner === "needs_you" || owner === "unknown" ? owner : "done";
    case "error":
      return "errored";
    case "unknown":
      // The view cannot tell, so the row may not say that it is done.
      return owner === "done" ? "unknown" : owner;
    default:
      return "running";
  }
}

/**
 * Rank owner rows and mark unseen settlements. The open Session borrows the
 * same live readout as its footer while the bulk feed catches up.
 */
export function buildInboxView(
  agents: readonly AppAgent[],
  sessions: readonly LaterMemberInboxItem[],
  selectedAgentId: string | null = null,
  openSession?: InboxOpenSessionState,
): InboxView {
  const knownAgents = new Set(agents.map((agent) => agent.agentId));
  const visible = sessions.filter(
    (session) =>
      "kind" in session ||
      (knownAgents.has(session.agentId) &&
        (selectedAgentId === null || session.agentId === selectedAgentId)),
  );
  return buildInboxSessionView(visible, openSession);
}

/** Apply the same Inbox policy to a page already filtered by its host owner. */
export function buildInboxSessionView(
  sessions: readonly LaterMemberInboxItem[],
  openSession?: InboxOpenSessionState,
): InboxView {
  const rows: InboxRow[] = [];
  const unavailable: InboxUnavailableRow[] = [];
  let unknownRows = 0;
  for (const session of sessions) {
    if ("kind" in session) {
      if (session.kind === "unknown") unknownRows += 1;
      continue;
    }
    if (session.state === "unavailable") {
      unavailable.push({
        agentId: session.agentId,
        sessionId: session.sessionId,
      });
      continue;
    }
    // Unseen says "finished", which an unknown state does not.
    const unseen =
      session.state !== "unknown" &&
      isUnseen(session.settledAt, session.visitedAt);
    // The open conversation and its row share Parakeet's live state. The bulk
    // owner feed still supplies timestamps and visit acknowledgements.
    const live =
      openSession?.agentId === session.agentId &&
      openSession.sessionId === session.sessionId
        ? openSession.state
        : undefined;
    const state = live ? inboxState(live, session.state) : session.state;
    const ready = live
      ? live.kind === "idle" && state !== "unknown"
      : state === "done" && session.settledAt === undefined;
    const tier = tierOf(state, unseen);
    rows.push({
      ...session,
      state,
      ready,
      unseen,
      tier,
      shelf: tier === "recent" ? "settled" : "active",
    });
  }
  rows.sort(compareInboxRows);
  return {
    active: rows.filter((row) => row.shelf === "active"),
    settled: rows.filter((row) => row.shelf === "settled"),
    unavailable: unavailable.sort(
      (a, b) =>
        a.agentId.localeCompare(b.agentId) ||
        a.sessionId.localeCompare(b.sessionId),
    ),
    unknownRows,
  };
}

/** What a list says at its end about rows it can only count. */
export function unknownRowsCopy(count: number): string {
  return count === 1
    ? "1 item can't be shown in this version."
    : `${String(count)} items can't be shown in this version.`;
}

/** Untouched conversations keep their ordering slot but have nothing to list. */
export function listedInboxRows(view: InboxView): readonly InboxRow[] {
  return [...view.active, ...view.settled].filter(
    (row) => !(row.title === "" && row.ready),
  );
}

/** The listed conversation with the latest activity, or null when none is listed. */
export function mostRecentRow(view: InboxView): InboxRow | null {
  return listedInboxRows(view).reduce<InboxRow | null>(
    (latest, row) =>
      latest === null || row.lastActivityAt > latest.lastActivityAt
        ? row
        : latest,
    null,
  );
}

/** Whether the member can read, send to and manage the Agent's conversations. */
export function converses(agent: AppAgent): boolean {
  return (
    agent.sessionOperations.includes("agent.read") &&
    agent.sessionOperations.includes("agent.send") &&
    agent.sessionOperations.includes("agent.manage")
  );
}

/** The Team owner's default Agent: the starter, or the first one they own. */
export function defaultAgent(
  agents: readonly AppAgent[],
): AppAgent | undefined {
  return agents.find(converses);
}

export function agentLabel(agent: AppAgent): string {
  return agent.name;
}
