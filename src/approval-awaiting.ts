import { approvals } from "@fungi.computer/agar/approvals";
import { AppError, failureMessage } from "@fungi.computer/agar/errors";
import type { CapabilityDirectory } from "@fungi.computer/agar";
import {
  approvalNeedsCredit,
  type ApprovalRecord,
  type ApprovalView,
} from "@fungi.computer/approvals";
import { visibleApprovalText } from "@fungi.computer/approvals/text";
import { sessionKey } from "./inbox-identity.js";
import { useCallback, useEffect, useRef, useState } from "react";

/** How often a running tool call is asked what it is waiting on. */
const POLL_MS = 2000;
/**
 * How often an open conversation looks when nothing reports a running call.
 * Whether live activity marks a call that waits on a person as running depends
 * on the rail that runs the Agent (a run on a celld exec shard never found its
 * approval while this signal gated the poll), so an open conversation must
 * still find its approval, only more slowly.
 */
const IDLE_POLL_MS = 5000;

/** How many failed reads in a row are told to the person. */
export const UNREAD_AFTER = 3;

/** The directories whose failing list the person has already been told about. */
const toldUnlisted = new WeakSet<CapabilityDirectory>();

/** A refused old window is waiting to move, not reporting an approvals outage. */
export const isSelectionChanged = (cause: unknown): boolean =>
  cause instanceof AppError && cause.code === "SELECTION_CHANGED";

/**
 * Count one poller's failed lists, and tell the person once however many
 * pollers share the directory. A list that answers starts over.
 */
function unlistedReporter(
  directory: CapabilityDirectory,
  tell: ((cause: unknown) => void) | undefined,
) {
  let failures = 0;
  return {
    listed() {
      failures = 0;
      toldUnlisted.delete(directory);
    },
    failed(cause: unknown) {
      if (isSelectionChanged(cause)) return;
      failures += 1;
      if (failures < UNREAD_AFTER || !tell || toldUnlisted.has(directory))
        return;
      toldUnlisted.add(directory);
      tell(cause);
    },
  };
}

/** What the person reads when the pending approvals cannot be listed. */
export const unlistedMessage = (cause: unknown): string =>
  `${failureMessage("Pending approvals could not be loaded", cause)} Grove keeps trying.`;

/**
 * The records this Session has parked for a person. A write that needs
 * approval ends its call at once, so no tool result names its record: the
 * owner lists the pending records every few seconds while the conversation is
 * open, faster while any call is running. A card stays until it is answered,
 * withdrawn with its Session or expired; it never depends on a live call.
 */
export function useWaitingRecordIds(
  capabilities: CapabilityDirectory | undefined,
  agentId: string,
  sessionId: string,
  running: boolean,
  /** Called after every list that answered. */
  onListed?: () => void,
  /** The list keeps failing. */
  onUnlisted?: (cause: unknown) => void,
): readonly string[] {
  const [ids, setIds] = useState<readonly string[]>([]);
  // A change of pace restarts the poll, never the count of its failures.
  const reporter = useRef<ReturnType<typeof unlistedReporter> | null>(null);
  useEffect(() => {
    reporter.current = capabilities
      ? unlistedReporter(capabilities, onUnlisted)
      : null;
  }, [capabilities, onUnlisted]);
  useEffect(() => {
    if (capabilities === undefined) {
      setIds([]);
      return;
    }
    const directory = capabilities;
    let active = true;
    async function read() {
      // A Team that did not give Grove its approvals has none to wait for. The
      // permission can change while the chat is open, so each poll asks.
      if (!directory.has(approvals)) {
        setIds((current) => (current.length === 0 ? current : []));
        return;
      }
      try {
        const page = await directory.require(approvals).list({
          state: "pending",
          requesterSession: { agentId, sessionId },
          limit: 100,
          readsFingerprint: true,
          readsPrice: true,
        });
        const next = page.items
          .filter(
            (view) =>
              view.record.requester.agentId === agentId &&
              view.record.requester.sessionId === sessionId,
          )
          .map((view) => view.record.recordId);
        if (!active) return;
        reporter.current?.listed();
        setIds((current) => (current.join() === next.join() ? current : next));
        onListed?.();
      } catch (cause) {
        console.warn("Grove could not list pending approvals", cause);
        if (active) reporter.current?.failed(cause);
      }
    }
    void read();
    const timer = setInterval(
      () => void read(),
      running ? POLL_MS : IDLE_POLL_MS,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [capabilities, agentId, sessionId, running, onListed]);
  return ids;
}

/** Approved, and no result yet. */
const workingStates = ["approved", "claimed", "waiting"] as const;
const isWorking = (state: ApprovalRecord["state"]) =>
  workingStates.some((working) => working === state);
/** How long a failed or lost result stays on screen before the card goes. */
const ENDED_SHOWN_MS = 6000;

/** One approved request of this Session that has no result yet. */
export type WorkingRecord = Readonly<{
  record: ApprovalRecord;
  /** Current member-bound retry rights and the original enforced price. */
  view?: ApprovalView;
  /** When it was approved: the change time first seen, kept across later ones. */
  since: number;
  /** It ended badly and is still shown: refused by the host, or lost. */
  ended?: "refused" | "unknown" | undefined;
}>;

/** The host's refusals that come without words of their own. */
function unwordedCause(reason: NonNullable<ApprovalRecord["reason"]>): string {
  switch (reason) {
    case "not-granted":
      return "This Agent no longer has access to the App.";
    case "read-only":
      return "This Agent's access to the App is now read-only.";
    case "fenced":
      return "The App or this Agent's access changed after it asked.";
    case "not-executed":
      return "The App could not start the write.";
    default:
      return `Reason: ${reason}.`;
  }
}

/**
 * How the host ended approved work without its result; nothing for a person's
 * own "no", and nothing for a call that ended because a person stopped it.
 */
export function refusal(record: ApprovalRecord) {
  const { reason, refusalDetail } = record;
  if (refusalDetail === undefined && reason === "declined") return undefined;
  if (record.state === "withdrawn" && record.withdrawalCause !== "restarted")
    return undefined;
  return {
    ended: reason === "unfinished" ? "did not finish" : "did not run",
    cause: visibleApprovalText(
      refusalDetail ?? (reason === null ? "" : unwordedCause(reason)),
    ),
  };
}

type WorkingListeners = Readonly<{
  /** The rows changed. */
  onChange: (records: readonly WorkingRecord[]) => void;
  /** Work the person approved, or saw waiting, was ended by the host. */
  onDenied: (record: ApprovalRecord) => void;
  /** The state of approved work keeps failing to load. */
  onUnread: (cause: unknown) => void;
}>;

/**
 * Follow each approved request of one Session until the ledger reports how it
 * ended. It reads only while it follows something.
 */
function followWork(
  directory: CapabilityDirectory,
  agentId: string,
  sessionId: string,
  listeners: WorkingListeners,
) {
  /** By record id; no row until a read shows the request is working. */
  const followed = new Map<string, WorkingRecord | null>();
  const ended = new Set<string>();
  const reading = new Set<string>();
  const forgetting = new Set<ReturnType<typeof setTimeout>>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let seeded = false;
  let seeding = false;
  /** Failed reads in a row, by record id and for the one list. */
  const failures = new Map<string, number>();
  let told = false;
  let active = true;

  function publish() {
    if (!active) return;
    listeners.onChange(
      [...followed.values()].filter((entry) => entry !== null),
    );
    const due = [...followed.values()].some(
      (entry) =>
        entry?.ended === undefined || approvalNeedsCredit(entry.record),
    );
    if (due && timer === undefined)
      timer = setInterval(() => {
        for (const [recordId, entry] of followed)
          if (entry?.ended === undefined || approvalNeedsCredit(entry.record))
            void read(recordId);
      }, POLL_MS);
    else if (!due) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  /** Tell the person once reads keep failing; each failure is logged. */
  function failed(key: string, cause: unknown) {
    if (isSelectionChanged(cause)) return;
    const count = (failures.get(key) ?? 0) + 1;
    failures.set(key, count);
    if (!active || told || count < UNREAD_AFTER) return;
    told = true;
    listeners.onUnread(cause);
  }

  /** One key answered, or is no longer asked for. */
  function answered(key: string) {
    failures.delete(key);
    if (failures.size === 0) told = false;
  }

  function finish(recordId: string) {
    answered(recordId);
    ended.add(recordId);
    followed.delete(recordId);
  }

  /** Keep a bad ending on screen for a moment, and read it no more. */
  function linger(
    entry: WorkingRecord,
    how: NonNullable<WorkingRecord["ended"]>,
  ) {
    const { recordId } = entry.record;
    ended.add(recordId);
    followed.set(recordId, { ...entry, ended: how });
    const forget = setTimeout(() => {
      forgetting.delete(forget);
      followed.delete(recordId);
      publish();
    }, ENDED_SHOWN_MS);
    forgetting.add(forget);
  }

  /** Take one view of a record, from a list, a read or an answer. */
  function see(view: ApprovalView) {
    const { record } = view;
    const { recordId, state } = record;
    if (
      record.requester.agentId !== agentId ||
      record.requester.sessionId !== sessionId ||
      ended.has(recordId)
    )
      return;
    const held = followed.get(recordId);
    const entry = {
      record,
      view,
      since:
        held !== undefined &&
        held !== null &&
        held.record.creditRetry === record.creditRetry
          ? held.since
          : record.updatedAt,
    };
    if (isWorking(state)) {
      followed.set(recordId, entry);
    } else if (approvalNeedsCredit(record)) {
      // This is the existing work card's recovery, not a transient toast. Keep
      // reading its member-bound view so a retry in another window is seen.
      answered(recordId);
      followed.set(recordId, { ...entry, ended: "refused" });
    } else if (held === undefined) {
      return;
    } else if (state === "pending" || state === "requested") {
      followed.delete(recordId);
    } else if (state === "outcome_unknown") {
      answered(recordId);
      linger(entry, "unknown");
    } else {
      finish(recordId);
      const cut = state === "denied" || state === "withdrawn";
      if (cut && active && refusal(record) !== undefined) {
        listeners.onDenied(record);
        linger(entry, "refused");
      }
    }
    publish();
  }

  async function read(recordId: string) {
    if (reading.has(recordId) || !directory.has(approvals)) return;
    reading.add(recordId);
    try {
      const view = await directory
        .require(approvals)
        .get({ recordId, readsFingerprint: true, readsPrice: true });
      answered(recordId);
      if (!active) return;
      if (view !== null) see(view);
      else {
        finish(recordId);
        publish();
      }
    } catch (cause) {
      console.warn("Grove could not read approved work", cause);
      failed(recordId, cause);
    } finally {
      reading.delete(recordId);
    }
  }

  return {
    see,
    /** A request left the pending list: find out where it went. */
    follow(recordId: string) {
      if (followed.has(recordId) || ended.has(recordId)) return;
      followed.set(recordId, null);
      publish();
      void read(recordId);
    },
    /** Recover working rows once, then typed credit denials on the existing pending-list poll. */
    async seed() {
      if (seeding || !directory.has(approvals)) return;
      seeding = true;
      try {
        const pages = await Promise.all(
          [...(seeded ? [] : workingStates), "denied" as const].map((state) => {
            const input = {
              state,
              requesterSession: { agentId, sessionId },
              limit: 100,
              readsFingerprint: true,
              readsPrice: true,
            } as const;
            const capability = directory.require(approvals);
            if (state === "denied")
              return capability.list({
                ...input,
                refusalCode: "credit_required",
              });
            return capability.list(input);
          }),
        );
        seeded = true;
        answered("list");
        if (active) for (const view of pages.flatMap((p) => p.items)) see(view);
      } catch (cause) {
        console.warn("Grove could not list approved work", cause);
        failed("list", cause);
      } finally {
        seeding = false;
      }
    },
    /** The requests still followed, for the holder that replaces this one. */
    unfinished: () => [...followed.keys()].filter((id) => !ended.has(id)),
    stop() {
      active = false;
      clearInterval(timer);
      for (const forget of forgetting) clearTimeout(forget);
    },
  };
}

/**
 * The approved work of one Session that still runs. An answer given here is
 * reported with `see`; one given elsewhere, with `follow` once its record
 * leaves the pending list; anything approved before this opened is listed once.
 */
export function useWorkingRecords(
  capabilities: CapabilityDirectory | undefined,
  agentId: string,
  sessionId: string,
  {
    onDenied,
    onUnread,
  }: Readonly<{
    /** Approved work, or a request seen waiting, was ended by the host. */
    onDenied: (record: ApprovalRecord) => void;
    /** The state of approved work keeps failing to load. */
    onUnread: (cause: unknown) => void;
  }>,
) {
  const [records, setRecords] = useState<readonly WorkingRecord[]>([]);
  const work = useRef<ReturnType<typeof followWork>>();
  /**
   * Only the ids cross a replaced connection, and the new holder reads each
   * again: a restart can end approved work while nothing lists it.
   */
  const carried = useRef<readonly string[]>([]);
  useEffect(() => {
    // Never carry a previous holder's records across a capability replacement.
    setRecords([]);
    if (capabilities === undefined) return undefined;
    const current = followWork(capabilities, agentId, sessionId, {
      onChange: setRecords,
      onDenied,
      onUnread,
    });
    work.current = current;
    for (const recordId of carried.current) current.follow(recordId);
    return () => {
      carried.current = current.unfinished();
      current.stop();
      work.current = undefined;
    };
  }, [capabilities, agentId, sessionId, onDenied, onUnread]);
  const see = useCallback((view: ApprovalView) => {
    work.current?.see(view);
  }, []);
  const follow = useCallback((recordId: string) => {
    work.current?.follow(recordId);
  }, []);
  const seed = useCallback(() => {
    void work.current?.seed();
  }, []);
  return { records, see, follow, seed };
}

/**
 * Which conversations have an approval parked for a person, so a conversation
 * that is not open still shows it is waiting. Read every few seconds while the
 * list is on screen; a failed read keeps the last answer.
 */
export function useAwaitingApprovalSessions(
  capabilities: CapabilityDirectory | undefined,
  /** The list keeps failing. */
  onUnlisted?: (cause: unknown) => void,
): ReadonlySet<string> {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!capabilities?.has(approvals)) {
      setKeys(new Set());
      return;
    }
    const directory = capabilities;
    const reporter = unlistedReporter(directory, onUnlisted);
    let active = true;
    async function read() {
      try {
        const page = await directory.require(approvals).list({
          state: "pending",
          limit: 100,
          readsFingerprint: true,
          readsPrice: true,
        });
        reporter.listed();
        const next = new Set(
          page.items.flatMap((view) => {
            const { agentId, sessionId } = view.record.requester;
            return view.canAnswer && agentId !== null && sessionId !== null
              ? [sessionKey(agentId, sessionId)]
              : [];
          }),
        );
        if (active)
          setKeys((current) =>
            [...current].sort().join() === [...next].sort().join()
              ? current
              : next,
          );
      } catch (cause) {
        console.warn("Grove could not list pending approvals", cause);
        if (active) reporter.failed(cause);
      }
    }
    void read();
    const timer = setInterval(() => void read(), IDLE_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [capabilities, onUnlisted]);
  return keys;
}
