import * as Redacted from "effect/Redacted";
import { visibleApprovalText } from "@fungi.computer/approvals/text";
import { interactionTitleLimit } from "@fungi.computer/whistle/wire";
import { approvals } from "@fungi.computer/agar/approvals";
import type { CapabilityDirectory } from "@fungi.computer/agar";
import {
  MAX_APPROVAL_DENIAL_NOTE_LENGTH,
  approvalDisplayText,
  type ApprovalView,
  type ApprovalAnswerInput,
} from "@fungi.computer/approvals";
import {
  approvalCardCopy,
  approvalRefusal,
  useApprovalAwaiting,
  useParakeetInteractions,
  useTimeline,
  type ApprovalSource,
} from "@fungi.computer/parakeet/headless";
import { Button } from "@fungi.computer/caps/components/button";
import { failureMessage } from "@fungi.computer/agar/errors";
import { useWaitingRecordIds } from "./approval-awaiting.js";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
      return "publishing Sites, and also Apps, forks and Team dashboard changes";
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

/**
 * One pending record, owned for as long as the conversation lists it, whether
 * or not its tool row is scrolled into view. The owner supplies the current
 * view and rights; the composer asks about it and sends the answer here.
 */
function ApprovalOwner({
  recordId,
  capabilities,
  agentId,
}: Readonly<{
  recordId: string;
  capabilities: CapabilityDirectory;
  agentId: string;
}>) {
  const store = useParakeetInteractions();
  const [view, setView] = useState<ApprovalView | null>();
  const latest = useRef<ApprovalView | undefined>(undefined);
  const listeners = useRef(new Set<() => void>());
  const show = useCallback((next: ApprovalView | null) => {
    latest.current = next ?? undefined;
    setView(next);
    for (const listener of listeners.current) listener();
  }, []);
  useEffect(() => {
    // Never carry a previous holder's metadata across a capability replacement.
    latest.current = undefined;
    setView(undefined);
  }, [capabilities]);
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const next = await capabilities.require(approvals).get({ recordId });
        if (active) show(next);
      } catch (cause) {
        console.warn("Grove could not read the approval", cause);
      }
    }
    void read();
    return () => {
      active = false;
    };
  }, [capabilities, recordId, show]);
  const answerable =
    view?.canAnswer === true && view.record.state === "pending";
  const module = view?.record.module;
  const access = view?.record.access;
  const appName = view?.record.description.subject?.displayName ?? "this App";
  const agentName = visibleApprovalText(
    view?.record.requester.displayName ?? "this Agent",
  );
  const namedTitle = `Give ${agentName} the Publish Apps permission?`;
  const fullNameFits = namedTitle.length <= interactionTitleLimit;
  const permissionTitle = fullNameFits
    ? namedTitle
    : "Give this Agent the Publish Apps permission?";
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
        const answer =
          input.decision === "always-allow"
            ? undefined
            : {
                recordId: input.recordId,
                decision: input.decision,
                expectedRevision: input.expectedRevision,
              };
        if (answer === undefined)
          return { kind: "refused", reason: "not-eligible" };
        const result = await answerApproval(
          capabilities,
          input.denialNote === undefined
            ? answer
            : { ...answer, denialNote: input.denialNote },
        );
        // The owner's returned view, never an assumption that the answer applied.
        if (result.kind === "answered") show(result.view);
        return result;
      },
      family:
        !family || module === undefined || access === undefined
          ? undefined
          : {
              label:
                module === "git.team.apps"
                  ? "Always allow (gives the Publish Apps permission)"
                  : `Always allow ${appName} to ${access === "write" ? "make changes" : "act outside Fungi"}`,
              confirmation:
                module === "git.team.apps"
                  ? {
                      title: permissionTitle,
                      label: "Give permission",
                    }
                  : undefined,
              summary:
                module === "git.team.apps" && coverage !== undefined
                  ? `This covers ${coverage}, without asking again. You can take it back in the Agent’s Connectors permissions.${fullNameFits ? "" : ` Agent: ${agentName}.`}`
                  : undefined,
              activeSummary:
                module === "git.team.apps"
                  ? `Publish Apps is on for ${agentName}. Approve this action to continue.`
                  : undefined,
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
    agentId,
    family,
    module,
    access,
    appName,
    agentName,
    permissionTitle,
    fullNameFits,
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
    enabled: true,
    home: "",
    width: 72,
    noteLimit: MAX_APPROVAL_DENIAL_NOTE_LENGTH,
    onFailure: reportFailure,
    onUnshowable: (message) => {
      store.toast({ variant: "error", message });
    },
  });
  return null;
}

function reportFailure(cause: unknown) {
  console.warn(answerFailure, Redacted.make(cause));
}

/**
 * Own every approval this Session has parked: each is read from its
 * member-bound owner and put in the composer's queue, where the question is
 * asked. A card disappears when it is answered, withdrawn or expired.
 */
export function ApprovalOwners({
  capabilities,
  agentId,
  sessionId,
  children,
}: Readonly<{
  capabilities: CapabilityDirectory | undefined;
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
  const ids = useWaitingRecordIds(capabilities, agentId, sessionId, running);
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
            />
          ))}
      {children}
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

/** A standalone review of the same ledger record the Session composer answers. */
export function ApprovalRequestCard({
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
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const { record } = view;
  const copy = approvalCardCopy(view, undefined, {
    width: 72,
    home: "",
    now: Date.now(),
  }).content;
  const fields = record.description.fields ?? [];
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
  const action =
    record.description.subject?.operationLabel ??
    `${record.module}.${record.operation}`;
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - record.requestedAt) / 60_000),
  );
  async function answer(decision: "approve" | "deny") {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    try {
      const result = await answerApproval(capabilities, {
        recordId: record.recordId,
        expectedRevision: record.revision,
        decision,
      });
      if (result.kind === "refused")
        notify(approvalRefusal(result.reason, decision));
      onChanged();
    } catch (cause) {
      const message = failureMessage(
        "Couldn't send your approval answer",
        cause,
      );
      reportFailure(cause);
      notify(message);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  return (
    <article
      aria-label={`${record.requester.displayName}: ${action}`}
      className="border-b border-base-300 last:border-b-0"
    >
      <div className="grid grid-cols-[1fr_auto] items-start gap-x-3 px-3 py-1 @min-[800px]:grid-cols-[minmax(7rem,1fr)_minmax(12rem,3fr)_minmax(7rem,1fr)_3rem_10rem] @min-[800px]:items-center @min-[800px]:py-0">
        <span className="flex min-w-0 items-center gap-2 text-sm @min-[800px]:h-8">
          <span
            aria-hidden="true"
            className="size-2 flex-none rounded-full bg-warning"
          />
          {record.requester.displayName}
        </span>
        <details className="col-span-2 row-start-2 min-w-0 text-sm @min-[800px]:col-span-1 @min-[800px]:row-start-auto">
          <summary className="cursor-pointer py-1 [overflow-wrap:anywhere] @min-[800px]:truncate">
            {action}
          </summary>
          <div className="space-y-2 pb-3">
            <dl className="space-y-1">
              {fields.map((field, index) => (
                <div key={index}>
                  <dt className="text-dim">{field.label}</dt>
                  <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {field.value}
                  </dd>
                </div>
              ))}
              {record.description.omittedFields ? (
                <div>
                  <dt>More input fields</dt>
                  <dd>{record.description.omittedFields}</dd>
                </div>
              ) : null}
              {copy.details?.map((field) => (
                <div key={field.label}>
                  <dt className="text-dim">{field.label}</dt>
                  <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {field.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </details>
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
        <div className="col-span-2 flex gap-2 py-1 @min-[800px]:col-span-1 @min-[800px]:py-0">
          <Button
            size="sm"
            disabled={pending || !view.canAnswer}
            onClick={() => void answer("approve")}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending || !view.canAnswer}
            onClick={() => void answer("deny")}
          >
            Deny
          </Button>
        </div>
        <p className="col-span-2 pb-2 text-xs text-dim @min-[800px]:col-span-5">
          {copy.summary}
        </p>
      </div>
    </article>
  );
}
