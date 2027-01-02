import {
  describeCreditRefusal,
  type CreditNoticeFacts,
  type CreditRefusalSubject,
} from "@fungi.computer/agar/failure";
import { useCreditNoticeFacts } from "@fungi.computer/agar/react";
import * as Redacted from "effect/Redacted";
import {
  oneApprovalLine,
  approvalCostText,
  approvalSummaryWithoutPrice,
  visibleApprovalText,
} from "@fungi.computer/approvals/text";
import { approvals } from "@fungi.computer/agar/approvals";
import { failureMessage } from "@fungi.computer/agar/errors";
import type { CapabilityDirectory, HostUi } from "@fungi.computer/agar";
import { useApprovalCredit, useApprovalPreview } from "./approval-preview.js";
import { GroveViews } from "./grove-views.js";
import {
  MAX_APPROVAL_DENIAL_NOTE_LENGTH,
  approvalNeedsCredit,
  approvalDisplayText,
  type ApprovalRecord,
  type ApprovalView,
  type ApprovalAnswerInput,
} from "@fungi.computer/approvals";
import {
  approvalRefusal,
  approvalWorkName,
  createParakeetInteractions,
  useApprovalAwaiting,
  useParakeetInteractions,
  useTimeline,
  type ApprovalSource,
} from "@fungi.computer/parakeet/headless";
import { ApprovalCard, ApprovalCreditContext } from "@fungi.computer/parakeet";
import { Button } from "@fungi.computer/caps/components/button";
import { Status } from "@fungi.computer/caps/components/status";
import {
  UNREAD_AFTER,
  refusal,
  unlistedMessage,
  useWaitingRecordIds,
  useWorkingRecords,
  type WorkingRecord,
} from "./approval-awaiting.js";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

const answerFailure =
  "Couldn't send your answer. It may not have been recorded.";

/** A standing grant still covers the whole Publish Apps family. */
function publicationCoverage(
  operation: string | undefined,
): string | undefined {
  switch (operation) {
    case "sites.publish":
      return "publishing Sites and changing who can open them, and also Apps, forks and Team dashboard changes";
    case "apps.fork":
      return "forking Apps, and also other Apps, Sites and Team dashboard changes";
    case "apps.publish":
      return "recording App Releases, and also Apps, forks, Sites and Team dashboard changes";
    case "apps.accept":
      return "accepting App Releases, and also Apps, forks, Sites and Team dashboard changes";
    case "apps.dashboard":
      return "changing the Team dashboard, and also Apps, forks and Sites";
    default:
      return undefined;
  }
}

/** The toast for approved work the host ended, naming its own cause. */
export function deniedMessage(record: ApprovalRecord): string | undefined {
  const refused = refusal(record);
  if (refused === undefined) return undefined;
  return `${approvalWorkName(record)} ${refused.ended}. ${refused.cause}`.trim();
}

/** Host actions and read-only credit facts accepted by the existing approval cards. */
export type ApprovalUi = Pick<
  HostUi,
  "reportApprovalPreview" | "creditNoticeFacts"
> &
  Partial<Pick<HostUi, "openTeamBilling">>;

function creditSubject(
  record: ApprovalRecord,
): CreditRefusalSubject | undefined {
  if (record.operation === "generateVideo") return "video";
  if (record.operation === "generateImage") return "picture";
  return undefined;
}
function creditWords(
  entry: WorkingRecord,
  facts: CreditNoticeFacts | undefined,
) {
  return describeCreditRefusal({
    subject: creditSubject(entry.record),
    priceMilliunits: entry.view?.priceMilliunits,
    facts,
    cause: entry.record.refusalDetail,
    beforeProvider: true,
  });
}

function endedWords({ record, ended }: WorkingRecord) {
  if (ended === undefined) return undefined;
  if (ended === "unknown")
    return { tone: "warning", words: "Result unknown" } as const;
  const refused = refusal(record);
  if (refused === undefined) return undefined;
  const { cause } = refused;
  const words = `${refused.ended.charAt(0).toUpperCase()}${refused.ended.slice(1)}. ${cause}`;
  return { tone: "error", words: words.trim() } as const;
}

/**
 * One pending record, owned for as long as the conversation lists it, whether
 * or not its tool row is scrolled into view. The owner supplies the current
 * view and rights; the composer asks about it and sends the answer here.
 */
function ApprovalOwner({
  recordId,
  capabilities,
  agentId,
  onList,
  onUnread,
  onView,
}: Readonly<{
  /** Every view of the record, so approved work is followed from the answer. */
  onView: (view: ApprovalView) => void;
  /** Calls `read` again after each list; returns how to stop. */
  onList: (read: () => void) => () => void;
  /** This record still could not be read after a few lists. */
  onUnread: (cause: unknown) => void;
  recordId: string;
  capabilities: CapabilityDirectory;
  agentId: string;
}>) {
  const store = useParakeetInteractions();
  const [view, setView] = useState<ApprovalView | null>();
  const latest = useRef<ApprovalView | undefined>(undefined);
  const listeners = useRef(new Set<() => void>());
  const show = useCallback(
    (next: ApprovalView | null) => {
      latest.current = next ?? undefined;
      setView(next);
      if (next !== null) onView(next);
      for (const listener of listeners.current) listener();
    },
    [onView],
  );
  const holder = useRef(capabilities);
  useEffect(() => {
    // Never carry a previous holder's metadata across a capability replacement.
    holder.current = capabilities;
    latest.current = undefined;
    setView(undefined);
  }, [capabilities]);
  useEffect(() => {
    let active = true;
    let reading = false;
    let read = false;
    let failures = 0;
    // A record the composer never received has no Approve or Deny, and its
    // Agent waits: every list asks for it again until it answers.
    async function readRecord() {
      if (reading || read) return;
      reading = true;
      try {
        const next = await capabilities
          .require(approvals)
          .get({ recordId, readsFingerprint: true, readsPrice: true });
        read = true;
        if (active) show(next);
      } catch (cause) {
        console.warn("Grove could not read the approval", cause);
        failures += 1;
        if (active && failures === UNREAD_AFTER) onUnread(cause);
      } finally {
        reading = false;
      }
    }
    const stop = onList(() => void readRecord());
    void readRecord();
    return () => {
      active = false;
      stop();
    };
  }, [capabilities, recordId, show, onList, onUnread]);
  const answerable =
    view?.canAnswer === true && view.record.state === "pending";
  const module = view?.record.module;
  const access = view?.record.access;
  const appName = view?.record.description.subject?.displayName ?? "this App";
  const agentName = visibleApprovalText(
    view?.record.requester.displayName ?? "this Agent",
  );
  const coverage = publicationCoverage(view?.record.operation);
  const family =
    view?.canSetAutoApprove === true &&
    (module !== "git.team.apps" || coverage !== undefined);
  const source = useMemo<ApprovalSource | undefined>(() => {
    if (!answerable) return undefined;
    return {
      snapshot: () => latest.current,
      subscribe: (listener) => {
        listeners.current.add(listener);
        return () => {
          listeners.current.delete(listener);
        };
      },
      answer: async (input) => {
        const { decision, ...pinned } = input;
        if (decision === "always-allow")
          return { kind: "refused", reason: "not-eligible" };
        const result = await answerApproval(capabilities, {
          ...pinned,
          decision,
        });
        // The owner's returned view, never an assumption that the answer applied.
        if (result.kind === "answered") show(result.view);
        return result;
      },
      reread: async () => {
        const next = await capabilities
          .require(approvals)
          .get({ recordId, readsFingerprint: true, readsPrice: true });
        // A slow read must not put a replaced holder's request back.
        if (holder.current === capabilities) show(next);
      },
      family:
        !family || module === undefined || access === undefined
          ? undefined
          : {
              copy:
                module === "git.team.apps"
                  ? {
                      label: "Always allow…",
                      title: `Give ${agentName} the Publish Apps permission?`,
                      facts: [],
                      body: `This covers ${coverage ?? "publishing"}, without asking again. This includes new versions of forks your Team already uses. One with full access, like your shell, can act as whoever opens it. You can take it back in the Agent’s Connectors permissions.`,
                      confirm: "Give permission",
                      active: `Publish Apps is on for ${agentName}. Approve this action to continue.`,
                    }
                  : {
                      label: "Always allow…",
                      title: `Always allow ${visibleApprovalText(appName)} to ${access === "write" ? "make changes" : "act outside Fungi"}?`,
                      facts: [],
                      body: `${agentName} then ${access === "write" ? "makes changes in" : "acts outside Fungi through"} ${visibleApprovalText(appName)} without asking, until you choose Ask first under Full access beside its name.`,
                      confirm: "Always allow",
                      active: `Automatic approval is on for ${visibleApprovalText(appName)}. Approve this action to continue.`,
                    },
              enable: async () => {
                const result = await capabilities
                  .require(approvals)
                  .setAutoApprove({
                    scope: { agentId },
                    family: { module, access },
                    enabled: true,
                  });
                if (result.kind === "updated") return true;
                store.toast({
                  variant: "error",
                  message: approvalRefusal(result.reason, "always-allow"),
                });
                return false;
              },
            },
    };
  }, [
    answerable,
    capabilities,
    recordId,
    agentId,
    family,
    module,
    access,
    appName,
    agentName,
    coverage,
    show,
    store,
  ]);
  // A member who cannot answer is told once, in a line beside a composer that
  // stays usable: the request waits for someone who can.
  const waitingOnOthers = view?.record.state === "pending" && !view.canAnswer;
  useEffect(() => {
    if (!waitingOnOthers) return undefined;
    const message = `Waiting for approval from someone who can use ${appName}.`;
    store.report({ tone: "info", message });
    return () => {
      if (store.snapshot().notice?.message === message) store.report(undefined);
    };
  }, [waitingOnOthers, appName, store]);
  useApprovalAwaiting({
    source,
    store,
    home: "",
    width: 72,
    noteLimit: MAX_APPROVAL_DENIAL_NOTE_LENGTH,
    onFailure: reportFailure,
  });
  return null;
}

function reportFailure(cause: unknown) {
  console.warn(answerFailure, Redacted.make(cause));
}

/**
 * Own every approval this Session has parked: each is read from its
 * member-bound owner and put in the composer's queue, where the question is
 * asked. A card leaves when its request is withdrawn, expired or denied; an
 * approved one stays as running work until the ledger reports how it ended.
 */
export function ApprovalOwners({
  capabilities,
  ui,
  agentId,
  sessionId,
  children,
}: Readonly<{
  capabilities: CapabilityDirectory | undefined;
  ui?: ApprovalUi | undefined;
  agentId: string;
  sessionId: string;
  children: ReactNode;
}>) {
  const timeline = useTimeline();
  const running = useMemo(
    () =>
      [...timeline.settled, ...timeline.tail].some(
        (item) =>
          item.kind === "tool_group" &&
          item.tools.some((tool) => tool.status === "running"),
      ),
    [timeline.settled, timeline.tail],
  );
  const reads = useRef(new Set<() => void>());
  const onList = useCallback((read: () => void) => {
    reads.current.add(read);
    return () => {
      reads.current.delete(read);
    };
  }, []);
  const readAgain = useCallback(() => {
    for (const read of reads.current) read();
  }, []);
  const store = useParakeetInteractions();
  const { approvals: queue } = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
  );
  const views = useContext(GroveViews);
  const credit = useApprovalPreview(
    ui,
    queue.current,
    views?.value !== "approvals",
  );
  // One toast for the conversation, however many of its records fail.
  const told = useRef(false);
  const onUnread = useCallback(
    (cause: unknown) => {
      if (told.current) return;
      told.current = true;
      store.toast({
        variant: "error",
        message: `${failureMessage("An approval could not be loaded", cause)} Grove keeps trying. You can also answer it under Approvals.`,
      });
    },
    [store],
  );
  const onUnlisted = useCallback(
    (cause: unknown) => {
      store.toast({ variant: "error", message: unlistedMessage(cause) });
    },
    [store],
  );
  const onDenied = useCallback(
    (record: ApprovalRecord) => {
      const message = deniedMessage(record);
      if (message !== undefined) store.toast({ variant: "error", message });
    },
    [store],
  );
  const onUnchecked = useCallback(
    (cause: unknown) => {
      store.toast({
        variant: "error",
        message: `${failureMessage("Approved work could not be checked", cause)} Grove keeps trying.`,
      });
    },
    [store],
  );
  const { records, see, follow, seed } = useWorkingRecords(
    capabilities,
    agentId,
    sessionId,
    { onDenied, onUnread: onUnchecked },
  );
  const { facts: creditFacts, refresh: refreshCredit } = useCreditNoticeFacts(
    ui,
    records.some(({ record }) => approvalNeedsCredit(record)),
  );
  const creditRecords = records.filter(({ record }) =>
    approvalNeedsCredit(record),
  );
  const creditRecord =
    creditRecords.length === 1 ? creditRecords[0]?.record : undefined;
  const creditRecordId = creditRecord?.recordId;
  const creditRevision = creditRecord?.revision;
  const creditReference = useMemo(
    () =>
      creditRecordId === undefined || creditRevision === undefined
        ? undefined
        : { recordId: creditRecordId, revision: creditRevision },
    [creditRecordId, creditRevision],
  );
  const creditSentence = useApprovalCredit(ui, creditReference);
  const retrying = useRef(new Set<string>());
  const [creditErrors, setCreditErrors] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const [retryingIds, setRetryingIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const setCreditError = useCallback(
    (id: string, message: string | undefined) => {
      setCreditErrors((before) => {
        const next = new Map(before);
        if (message === undefined) next.delete(id);
        else next.set(id, message);
        return next;
      });
    },
    [],
  );
  const retryCredit = useCallback(
    async (entry: WorkingRecord) => {
      const view = entry.view;
      const id = entry.record.recordId;
      if (
        capabilities === undefined ||
        !view?.canAnswer ||
        view.fingerprint === undefined ||
        retrying.current.has(id)
      )
        return;
      retrying.current.add(id);
      setRetryingIds(new Set(retrying.current));
      setCreditError(id, undefined);
      try {
        const result = await capabilities.require(approvals).answer({
          recordId: id,
          expectedRevision: entry.record.revision,
          fingerprint: view.fingerprint,
          decision: "approve",
        });
        if (result.kind === "answered") see(result.view);
        else
          setCreditError(
            id,
            result.refusalDetail ??
              approvalRefusal(result.reason, "approve", result.stands),
          );
      } catch (cause) {
        setCreditError(id, failureMessage(answerFailure, cause));
      } finally {
        retrying.current.delete(id);
        setRetryingIds(new Set(retrying.current));
        refreshCredit();
      }
    },
    [capabilities, see, setCreditError, refreshCredit],
  );
  const onListed = useCallback(() => {
    seed();
    readAgain();
  }, [seed, readAgain]);
  const ids = useWaitingRecordIds(
    capabilities,
    agentId,
    sessionId,
    running,
    onListed,
    onUnlisted,
  );
  const listed = useRef(ids);
  useEffect(() => {
    for (const recordId of listed.current)
      if (!ids.includes(recordId)) follow(recordId);
    listed.current = ids;
  }, [ids, follow]);
  useEffect(() => {
    store.showWork(
      [...records]
        .sort(
          (a, b) =>
            Number(approvalNeedsCredit(b.record)) -
            Number(approvalNeedsCredit(a.record)),
        )
        .map((entry) => {
          const copy = approvalNeedsCredit(entry.record)
            ? creditWords(entry, creditFacts)
            : undefined;
          const error = creditErrors.get(entry.record.recordId);
          return {
            key: entry.record.recordId,
            name: copy?.title ?? approvalWorkName(entry.record),
            since: entry.since,
            ended:
              copy === undefined
                ? endedWords(entry)
                : {
                    tone: "error" as const,
                    words: [
                      (entry.record.recordId === creditRecordId
                        ? creditSentence
                        : undefined) ?? copy.message,
                      copy.payerMessage,
                      error,
                    ]
                      .filter(Boolean)
                      .join(" "),
                  },
            actions:
              copy === undefined
                ? undefined
                : [
                    ...(copy.action === "billing" &&
                    ui?.openTeamBilling !== undefined
                      ? [
                          {
                            label: "Add credit",
                            onSelect: () => {
                              void ui.openTeamBilling?.().then(
                                () => {
                                  refreshCredit();
                                },
                                () => {
                                  setCreditError(
                                    entry.record.recordId,
                                    "Billing could not be opened. Try opening this Team's Billing from the desktop.",
                                  );
                                },
                              );
                            },
                          },
                        ]
                      : []),
                    ...(entry.view?.canAnswer === true
                      ? [
                          {
                            label: "Try again",
                            disabled: retryingIds.has(entry.record.recordId),
                            onSelect: () => {
                              void retryCredit(entry);
                            },
                          },
                        ]
                      : []),
                  ],
          };
        }),
    );
  }, [
    records,
    store,
    creditFacts,
    creditRecordId,
    creditSentence,
    creditErrors,
    retryingIds,
    retryCredit,
    refreshCredit,
    setCreditError,
    ui,
  ]);
  useEffect(
    () => () => {
      store.showWork([]);
    },
    [store],
  );
  return (
    <>
      {capabilities === undefined
        ? null
        : ids.map((recordId) => (
            <ApprovalOwner
              key={recordId}
              recordId={recordId}
              capabilities={capabilities}
              agentId={agentId}
              onList={onList}
              onUnread={onUnread}
              onView={see}
            />
          ))}
      <ApprovalCreditContext.Provider value={credit}>
        {children}
      </ApprovalCreditContext.Provider>
    </>
  );
}

/** Both Grove surfaces send the revision shown, through the member-bound owner. */
function answerApproval(
  capabilities: CapabilityDirectory,
  input: ApprovalAnswerInput,
) {
  return capabilities.require(approvals).answer(input);
}

/** One line of a request's own words, safe to draw beside Approve. */
const rowText = (text: string) => visibleApprovalText(oneApprovalLine(text));

/**
 * A row of the Approvals tab: the conversation's own card for one ledger
 * record, folded to a line until the person opens it. Folded or open, the same
 * card takes the press, so its half second covers both.
 */
export function ApprovalRequestCard({
  view,
  ui,
  capabilities,
  placement,
  onMoved,
  onChanged,
  notify,
}: Readonly<{
  view: ApprovalView;
  ui?: ApprovalUi | undefined;
  capabilities: CapabilityDirectory;
  /** Changes whenever this row may have moved under the pointer. */
  placement: string;
  /** This row changed its height, so the rows below it moved. */
  onMoved: () => void;
  onChanged: () => void;
  notify: (message: string) => void;
}>) {
  const { record } = view;
  const [open, setOpen] = useState(false);
  const card = useRowCard({
    view,
    capabilities,
    onChanged,
    notify,
  });
  const credit = useApprovalPreview(ui, card, open);
  const drawn = useSyncExternalStore(
    card?.subscribe ?? noSubscription,
    card?.snapshot ?? noCard,
  );
  // All that decides how tall this row is; undefined once it is answered.
  const { step, details, whole } = drawn?.state ?? {};
  const moved = useRef(onMoved);
  moved.current = onMoved;
  useLayoutEffect(() => {
    moved.current();
  }, [open, step, details, whole, credit?.text]);
  useLayoutEffect(() => {
    // A folded row asks nothing but the request itself.
    if (!open) card?.dispatch({ type: "back" });
    card?.dispatch({ type: "appear" });
  }, [card, open, placement]);
  const origin = record.description.source;
  const sourceLabel =
    origin?.kind === "channel"
      ? `Outside · ${origin.provider.charAt(0).toUpperCase()}${origin.provider.slice(1)} channel`
      : origin?.kind === "session"
        ? "Agent Session"
        : "Origin unknown";
  const source = approvalDisplayText(
    origin !== undefined && "via" in origin && origin.via?.length
      ? `${sourceLabel} · via ${origin.via.join(" → ")}`
      : sourceLabel,
  );
  const requester = rowText(record.requester.displayName);
  const action = rowText(
    record.description.subject?.operationLabel ??
      `${record.module}.${record.operation}`,
  );
  // The input's first values say who or what it is about before anything opens.
  const about = [
    ...(view.priceMilliunits === undefined
      ? []
      : [approvalCostText(view.priceMilliunits)]),
    ...(record.description.fields ?? [])
      .slice(0, 3)
      .map(({ label, value }) => `${label}: ${value}`),
    (view.priceMilliunits === undefined
      ? record.description.summary
      : approvalSummaryWithoutPrice(record.description)) ?? "",
  ]
    .filter((part) => part !== "")
    .map(rowText)
    .join(" · ");
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - record.requestedAt) / 60_000),
  );
  function deny() {
    // Folded, Deny sends at once, so it waits for the half second as well.
    if (card?.snapshot().state.armed !== true) return;
    card.dispatch({ type: "deny" });
    // A reason begun while the row was open is not on screen: never send it.
    card.dispatch({ type: "note", text: "" });
    card.dispatch({ type: "deny" });
  }
  return (
    <article
      aria-label={`${requester}: ${action}`}
      // Its half second: a press now was meant for what was here before.
      aria-busy={drawn?.state.armed !== true || undefined}
      className="border-b border-base-300 last:border-b-0"
    >
      <div className="flex flex-col @min-[800px]:h-8 @min-[800px]:flex-row @min-[800px]:items-center">
        <button
          type="button"
          aria-expanded={open}
          disabled={!view.canAnswer}
          className="grid min-h-8 min-w-0 flex-1 cursor-pointer grid-cols-[1fr_auto] items-center gap-x-3 px-3 py-1 text-left text-sm @min-[800px]:grid-cols-[minmax(7rem,1fr)_minmax(12rem,3fr)_minmax(7rem,1fr)_3rem] @min-[800px]:py-0 pointer-coarse:min-h-11"
          onClick={() => {
            setOpen(!open);
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Status
              glyph="dot"
              size="compact"
              tone="warning"
              aria-label="Waiting for you"
            />
            {requester}
          </span>
          <span className="col-span-2 row-start-2 line-clamp-3 min-w-0 [overflow-wrap:anywhere] @min-[800px]:col-span-1 @min-[800px]:row-start-auto @min-[800px]:line-clamp-1">
            {action}
            {about === "" ? null : <span className="text-dim"> · {about}</span>}
          </span>
          <span
            aria-label="Source"
            className="col-span-2 text-xs text-dim @min-[800px]:col-span-1"
          >
            {source}
          </span>
          <time
            dateTime={new Date(record.requestedAt).toISOString()}
            className="col-start-2 row-start-1 text-right text-xs text-dim @min-[800px]:col-start-auto @min-[800px]:row-start-auto @min-[800px]:text-left"
          >
            {minutes < 1 ? "Now" : `${String(minutes)}m`}
          </time>
        </button>
        {open || !view.canAnswer ? null : (
          <div className="flex flex-none gap-2 px-3 pb-2 @min-[800px]:pb-0 @min-[800px]:pl-0">
            <Button
              size="sm"
              variant="outline"
              className="pointer-coarse:min-h-11 pointer-coarse:flex-1"
              disabled={drawn?.state.step !== "review"}
              onClick={deny}
            >
              Deny
            </Button>
            <Button
              size="sm"
              className="pointer-coarse:min-h-11 pointer-coarse:flex-1"
              disabled={drawn?.state.step !== "review"}
              onClick={() => {
                card?.dispatch({ type: "approve" });
              }}
            >
              Approve once
            </Button>
          </div>
        )}
      </div>
      {open && view.canAnswer && card !== undefined ? (
        <div className="px-3 pb-2">
          <ApprovalCreditContext.Provider value={credit}>
            <ApprovalCard
              key={card.key}
              card={card}
              onLeave={() => {
                setOpen(false);
              }}
            />
          </ApprovalCreditContext.Provider>
        </div>
      ) : null}
    </article>
  );
}

const noCard = () => undefined;
const noSubscription = () => () => undefined;

/** Hold one row's request on the card the conversation uses. */
function useRowCard({
  view,
  capabilities,
  onChanged,
  notify,
}: Readonly<{
  view: ApprovalView;
  capabilities: CapabilityDirectory;
  onChanged: () => void;
  notify: (message: string) => void;
}>) {
  const [store] = useState(createParakeetInteractions);
  const latest = useRef(view);
  const listeners = useRef(new Set<() => void>());
  useEffect(() => {
    latest.current = view;
    for (const listener of listeners.current) listener();
  }, [view]);
  const callbacks = useRef({ onChanged, notify });
  callbacks.current = { onChanged, notify };
  const source = useMemo<ApprovalSource>(
    () => ({
      snapshot: () => latest.current,
      subscribe: (listener) => {
        listeners.current.add(listener);
        return () => {
          listeners.current.delete(listener);
        };
      },
      answer: async ({ decision, ...shown }) => {
        // A standing permission is given in the conversation, never here.
        if (decision === "always-allow")
          return { kind: "refused", reason: "not-eligible" };
        try {
          return await answerApproval(capabilities, { ...shown, decision });
        } finally {
          callbacks.current.onChanged();
        }
      },
    }),
    [capabilities],
  );
  useApprovalAwaiting({
    source,
    store,
    home: "",
    width: 72,
    noteLimit: MAX_APPROVAL_DENIAL_NOTE_LENGTH,
    onFailure: reportFailure,
  });
  useEffect(
    () =>
      store.subscribeToasts(({ message }) => {
        callbacks.current.notify(message);
      }),
    [store],
  );
  const { approvals } = useSyncExternalStore(store.subscribe, store.snapshot);
  return approvals.current;
}
