import type { ApprovalListInput } from "@fungi.computer/approvals";
import type { AppRoot } from "@fungi.computer/agar";
import { approvals } from "@fungi.computer/agar/approvals";
import { failureMessage } from "@fungi.computer/agar/errors";
import { useMemberInbox } from "@fungi.computer/agar/inbox-query";
import { capabilityQuery, queryKeys } from "@fungi.computer/agar/query";
import { useStore } from "@fungi.computer/agar/react";
import { Button } from "@fungi.computer/caps/components/button";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { lazyGroveModule } from "./lost-module.js";
const ApprovalRequestCard = lazyGroveModule(async () => {
  const module = await import("./approval-owners.js");
  return module.ApprovalRequestCard;
});
import { sessionKey } from "./inbox-identity.js";
import { showConversationToast } from "./conversation-toast.js";
import { isSelectionChanged } from "./approval-awaiting.js";

/** Team requests whose Sessions have no row in this member's Inbox. */
export function useTeamApprovals(connection: AppRoot | null) {
  useSyncExternalStore(
    useCallback(
      (listener: () => void) =>
        connection?.capabilities.subscribe(listener) ?? (() => undefined),
      [connection],
    ),
    () => connection?.capabilities.version,
  );
  useStore(connection?.context);
  const allowed = connection?.capabilities.has(approvals) === true;
  const inbox = useMemberInbox(allowed ? connection : null);
  const options = capabilityQuery(
    connection,
    approvals,
    queryKeys.of(connection, "team-approvals"),
    (client) =>
      client.list({
        state: "pending",
        limit: 100,
        readsFingerprint: true,
        readsPrice: true,
      }),
  );
  const query = useInfiniteQuery({
    queryKey: options.queryKey,
    meta: options.meta,
    queryFn: ({ pageParam }) => {
      if (!connection) throw new Error("No App connection");
      const input: ApprovalListInput =
        pageParam === ""
          ? {
              state: "pending",
              limit: 100,
              readsFingerprint: true,
              readsPrice: true,
            }
          : {
              state: "pending",
              limit: 100,
              readsFingerprint: true,
              readsPrice: true,
              cursor: pageParam,
            };
      return connection.capabilities.require(approvals).list(input);
    },
    initialPageParam: "",
    getNextPageParam: (page) => page.nextCursor,
    enabled: allowed,
    retry: false,
    refetchInterval: allowed ? 5_000 : false,
  });
  const sessions = new Set(
    inbox.items.flatMap((item) =>
      "kind" in item ? [] : [sessionKey(item.agentId, item.sessionId)],
    ),
  );
  const items =
    allowed && inbox.status === "live"
      ? (query.data?.pages.flatMap((page) => page.items) ?? []).filter(
          (view) => {
            const { agentId, sessionId } = view.record.requester;
            return (
              view.canAnswer &&
              view.record.state === "pending" &&
              (agentId === null ||
                sessionId === null ||
                !sessions.has(sessionKey(agentId, sessionId)))
            );
          },
        )
      : [];
  const behind =
    isSelectionChanged(query.error) || isSelectionChanged(inbox.error);
  return { query, inbox, items, allowed, behind };
}

/** Standalone member-bound approvals; the ledger remains the answer authority. */
export function TeamApprovals({
  connection,
  state,
}: Readonly<{
  connection: AppRoot;
  state: ReturnType<typeof useTeamApprovals>;
}>) {
  const { query, inbox, items } = state;
  const failure = [query.error, inbox.error].find(
    (cause) => cause && !isSelectionChanged(cause),
  );
  const message = failure
    ? failureMessage("Couldn't load Team approvals", failure)
    : null;
  // A press meant for one row must not reach the row that takes its place.
  const [moves, setMoves] = useState(0);
  const onMoved = useCallback(() => {
    setMoves((count) => count + 1);
  }, []);
  const placement = JSON.stringify([
    moves,
    ...items.map(({ record, fingerprint }) => [
      record.recordId,
      record.revision,
      fingerprint,
    ]),
  ]);
  const notified = useRef<string | null>(null);
  useEffect(() => {
    if (!message || notified.current === message) return;
    notified.current = message;
    showConversationToast(connection.ui, {
      variant: "error",
      message,
    });
  }, [message, connection]);
  if (
    query.isSuccess &&
    inbox.status === "live" &&
    !failure &&
    !query.hasNextPage &&
    items.length === 0
  )
    return (
      <section aria-label="Team approvals" className="p-3 text-sm text-dim">
        Nothing needs your approval
      </section>
    );
  return (
    <section
      aria-label="Team approvals"
      className="@container min-h-0 flex-1 overflow-y-auto p-3"
    >
      <div className="overflow-hidden rounded-field border border-base-300">
        <div
          aria-hidden="true"
          className="hidden h-8 grid-cols-[minmax(7rem,1fr)_minmax(12rem,3fr)_minmax(7rem,1fr)_3rem] items-center gap-x-3 border-b border-base-300 px-3 text-xs text-dim @min-[800px]:grid"
        >
          <span>Agent</span>
          <span>Action</span>
          <span>Source</span>
          <span>Age</span>
        </div>
        {items.map((view) => (
          <ApprovalRequestCard
            key={view.record.recordId}
            view={view}
            ui={connection.ui}
            capabilities={connection.capabilities}
            placement={placement}
            onMoved={onMoved}
            onChanged={() => {
              void query.refetch();
            }}
            notify={(message) => {
              showConversationToast(connection.ui, {
                variant: "error",
                message,
              });
            }}
          />
        ))}
        {items.length === 0 &&
        !failure &&
        (query.isPending || inbox.status !== "live") ? (
          <p role="status" className="p-3 text-sm text-dim">
            Loading approvals…
          </p>
        ) : null}
      </div>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => {
            inbox.refresh();
            void query.refetch();
          }}
        >
          Refresh
        </Button>
        {query.hasNextPage ? (
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}
          >
            Load more requests
          </Button>
        ) : null}
      </div>
    </section>
  );
}
