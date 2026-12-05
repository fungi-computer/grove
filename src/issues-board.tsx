import type { AppRoot } from "@fungi.computer/agar";
import { describeAppError, failureMessage } from "@fungi.computer/agar/errors";
import {
  issueIndexRead,
  type AppIssueIndexHandle,
} from "@fungi.computer/agar/issues";
import { queryKeys } from "@fungi.computer/agar/query";
import { Button } from "@fungi.computer/caps/components/button";
import { Badge } from "@fungi.computer/caps/components/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@fungi.computer/caps/components/card";
import { Sigil } from "@fungi.computer/sigils";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { showConversationToast } from "./conversation-toast.js";

type IndexState = Awaited<ReturnType<AppIssueIndexHandle["status"]>>;
type IssueIndexRecord = NonNullable<
  IndexState["snapshot"]
>["report"]["records"][number];
type IssueStatus = IssueIndexRecord["status"];
const ISSUE_COLUMNS = [
  "needs-triage",
  "needs-info",
  "ready-for-agent",
  "ready-for-human",
  "in-progress",
  "resolved",
  "wontfix",
] as const satisfies readonly IssueStatus[];

function accessDenied(error: Error | null): boolean {
  return error !== null && describeAppError(error).action === "grant";
}

/** Read only the host's current member-admitted metadata, retaining Query's last good read. */
export function IssueBoard({
  connection,
  active,
}: {
  connection: AppRoot;
  active: boolean;
}): React.JSX.Element {
  const query = useQuery({
    queryKey: queryKeys.of(connection, "issue-index"),
    queryFn: () => connection.capabilities.require(issueIndexRead).status(),
    enabled: (state) => active && !accessDenied(state.state.error),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (state) =>
      active && !accessDenied(state.state.error) ? 5_000 : false,
  });
  const denied = accessDenied(query.error);
  const snapshot = denied ? null : query.data?.snapshot;
  const validation = query.data?.validation;
  const failure = query.error
    ? failureMessage("Couldn't read Team issues", query.error)
    : validation?.state === "failed"
      ? `Issue index ${validation.commit.slice(0, 8)} failed: ${
          validation.diagnostics.length
            ? validation.diagnostics
                .map((item) => `${item.path}: ${item.detail}`)
                .join("; ")
            : validation.failure === "publisher-unavailable"
              ? "Publisher unavailable"
              : validation.failure === "lease-expired"
                ? "Indexing worker's lease expired"
                : "the commit was rejected without a validation diagnostic"
        }`
      : null;
  const notified = useRef<string | null>(null);
  useEffect(() => {
    if (failure === null || notified.current === failure) return;
    notified.current = failure;
    showConversationToast(connection.ui, {
      variant: "error",
      message: failure,
    });
  }, [failure, connection]);
  return (
    <section className="min-w-0 p-3" aria-label="Team issue board">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">Team issues</h1>
          <p className="text-xs text-base-content/60">
            Indexed from the tracker repository’s default branch.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          data-issue-refresh
          disabled={denied || query.isFetching}
          onClick={() => {
            void query.refetch();
          }}
        >
          Refresh
        </Button>
      </header>
      {snapshot ? (
        <p className="mb-3 font-mono text-xs text-base-content/60">
          {snapshot.repository} · indexed at {snapshot.commit.slice(0, 8)} ·{" "}
          {indexedAge(snapshot.indexedAt)}
        </p>
      ) : null}
      <p role="status" className="mb-3 text-xs text-base-content/60">
        {denied
          ? "Issue access ended. Reopen Grove after your Team access is restored."
          : query.isPending
            ? "Loading indexed issues…"
            : validation?.state === "queued" || validation?.state === "running"
              ? `Indexing ${validation.commit.slice(0, 8)}: ${validation.state}. ${snapshot ? "Showing the last successful index." : "Waiting for the first successful index."}`
              : query.isError || validation?.state === "failed"
                ? snapshot
                  ? "Showing the last successful index."
                  : "No successful index is available yet."
                : !snapshot
                  ? "No indexed commits are available yet."
                  : ""}
      </p>
      {snapshot ? (
        <>
          <IssueColumns records={snapshot.report.records} />
          {snapshot.report.records.length === 0 ? (
            <p>No issues in this index.</p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

const issueStatusPresentation = {
  "needs-triage": { label: "Needs Triage", sigil: "list" },
  "needs-info": { label: "Needs Info", sigil: "read" },
  "ready-for-agent": { label: "Ready for Agent", sigil: "createAgents" },
  "ready-for-human": { label: "Ready for Human", sigil: "readConversations" },
  "in-progress": { label: "In Progress", sigil: "working" },
  resolved: { label: "Resolved", sigil: "complete" },
  wontfix: { label: "Won’t Fix", sigil: "restricted" },
} as const satisfies Record<
  IssueStatus,
  { label: string; sigil: Parameters<typeof Sigil>[0]["name"] }
>;

function indexedAge(timestamp: number): string {
  const elapsedMinutes = Math.max(
    0,
    Math.floor((Date.now() - timestamp) / 60_000),
  );
  if (elapsedMinutes < 1) return "just now";
  if (elapsedMinutes < 60) return `${String(elapsedMinutes)}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${String(elapsedHours)}h ago`;
  return `${String(Math.floor(elapsedHours / 24))}d ago`;
}

function IssueColumns({
  records,
}: {
  records: readonly IssueIndexRecord[];
}): React.JSX.Element {
  return (
    <div className="relative" data-issue-board-frame>
      <div
        className="grid auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-3 pr-8"
        data-issue-board
        tabIndex={0}
        aria-label="Issue columns; scroll horizontally to see more"
      >
        {ISSUE_COLUMNS.map((status) => (
          <IssueColumn key={status} status={status} records={records} />
        ))}
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={{
          top: 0,
          right: 0,
          bottom: 0,
          width: 56,
          backgroundImage:
            "linear-gradient(to left, var(--color-base-200) 0%, transparent 100%)",
        }}
      />
    </div>
  );
}

function IssueColumn({
  status,
  records,
}: {
  status: IssueStatus;
  records: readonly IssueIndexRecord[];
}): React.JSX.Element {
  const column = records.filter((record) => record.status === status);
  const presentation = issueStatusPresentation[status];
  return (
    <section
      aria-label={`${presentation.label}: ${String(column.length)}`}
      className="min-w-0"
      data-issue-status={status}
    >
      <h2 className="mb-2 flex items-center gap-2 font-medium">
        <Sigil name={presentation.sigil} size={20} />
        <span>{presentation.label}</span>
        <span className="ml-auto font-mono text-xs text-base-content/55">
          {column.length}
        </span>
      </h2>
      <div className="grid gap-2">
        {column.map((record) => (
          <IssueCard key={record.id} record={record} />
        ))}
      </div>
    </section>
  );
}

function priorityDotColor(priority: string): string {
  if (priority === "p0") return "var(--color-error)";
  if (priority === "p1") return "var(--color-warning)";
  if (priority === "p2") return "var(--color-info)";
  return "var(--color-base-content)";
}

function IssueCard({
  record,
}: {
  record: IssueIndexRecord;
}): React.JSX.Element {
  return (
    <Card variant="outline">
      <CardHeader>
        <span className="font-mono text-[0.6875rem] text-base-content/55">
          {record.id}
        </span>
        <CardTitle className="text-base">{record.title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-base-content/70">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: priorityDotColor(record.priority) }}
            />
            {record.priority}
          </span>
          {record.blocked ? (
            <Badge size="sm" tone="warning">
              Blocked
            </Badge>
          ) : null}
        </div>
        <p>{record.assignee ?? "Unassigned"}</p>
        {record.areas.length ? <p>{record.areas.join(" · ")}</p> : null}
      </CardContent>
    </Card>
  );
}
