import { Alert } from "@fungi.computer/caps/components/alert";
import { ScrollArea } from "@fungi.computer/caps/components/scroll-area";
import type { AppRoot } from "@fungi.computer/agar";
import {
  agentSessionRead,
  agentSessionWrite,
  openAppInbox,
} from "@fungi.computer/agar/agents";
import { readTeamInboxNoticePage } from "@fungi.computer/agar/inbox";
import { queryKeys } from "@fungi.computer/agar/query";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { Status } from "@fungi.computer/caps/components/status";
import { Button } from "@fungi.computer/caps/components/button";

/** Durable Team notices remain visible independently of Agent/session filters. */
export function TeamNotices({ app }: { app: AppRoot | null }) {
  const [after, setAfter] = useState<string | null>(null);
  const notices = useQuery({
    queryKey: queryKeys.of(app, "team-inbox-notices", after),
    // Notices come and go without an event of their own.
    refetchInterval: 60_000,
    enabled:
      app !== null &&
      (app.capabilities.has(agentSessionRead) ||
        app.capabilities.has(agentSessionWrite)),
    queryFn: async () => {
      if (!app) throw new Error("No App connection");
      const transport = await openAppInbox(app.capabilities);
      try {
        return await readTeamInboxNoticePage(transport, after);
      } finally {
        await transport.close();
      }
    },
  });
  const unread = notices.data?.unread ?? 0;
  const empty = !notices.data?.items.length && unread === 0;
  // An empty older page still needs its way back to the newest one.
  if (!notices.isError && empty && after === null) return null;
  return (
    <section aria-label="Team notices" className="min-h-0 shrink-0">
      <ScrollArea className="max-h-52 border-b border-base-300">
        {notices.isError ? (
          <Alert
            tone="error"
            title="Team notices are unavailable."
            description={notices.error.message}
            action={
              <Button
                variant="ghost"
                size="sm"
                disabled={notices.isFetching}
                onClick={() => {
                  void notices.refetch();
                }}
              >
                Retry
              </Button>
            }
          />
        ) : empty ? (
          <p className="m-0 px-3 py-2 text-sm">
            {notices.isPending ? "Loading older notices…" : "No older notices."}
          </p>
        ) : (
          <DataList density="compact" className="px-3 py-2">
            {notices.data?.items.map((notice) => (
              <DataRow key={notice.dispositionId}>
                <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-[var(--spacing-xs)]">
                  <Status
                    className="col-span-2 grid grid-cols-subgrid"
                    size="compact"
                    tone="warning"
                    label={
                      notice.kind === "seller-closed"
                        ? "Seller closed"
                        : notice.kind === "push-waiting"
                          ? "Push waiting"
                          : notice.kind === "workflow-chain"
                            ? "Workflow runs often"
                            : notice.kind === "build-on-merge"
                              ? notice.outcome === "waiting"
                                ? "New version waiting"
                                : "New version not installed"
                              : "Installed App safety notice"
                    }
                  />
                  <p className="m-0 col-start-2 text-sm [overflow-wrap:anywhere]">
                    {notice.kind === "seller-closed"
                      ? `${notice.sellerName} closed. Your installation of ${notice.displayName} continues; no new purchases are available.`
                      : notice.kind === "push-waiting"
                        ? `${notice.displayName} hasn't been able to take in a push to ${notice.repository} yet. The commits are safe in Git and Fungi keeps trying. Until then pages may be out of date, and workflows that start on this push wait and then start by themselves.`
                        : notice.kind === "workflow-chain"
                          ? `Pushes made by workflows started “${notice.workflowName}” from its “${notice.triggerName}” trigger ${String(notice.runs)} times in an hour. Nothing is stopped. If that is a loop, turn the trigger off in Trellis.`
                          : notice.kind === "build-on-merge"
                            ? notice.outcome === "waiting"
                              ? `A new version of ${notice.displayName} was merged in ${notice.repository} by someone who may not install Apps. Open the project's settings in Bonsai to build and install it.`
                              : `The version merged in ${notice.repository} was not installed. ${notice.displayName} keeps running as it was. ${notice.reason ?? "Open the project's settings in Bonsai to see why."}`
                            : `${notice.displayName} was removed. Fungi will disable it on your Team.`}
                  </p>
                </div>
              </DataRow>
            ))}
            {unread > 0 ? (
              <DataRow>
                <Status
                  size="compact"
                  tone="warning"
                  label={
                    unread === 1
                      ? "1 notice could not be read. Update Grove to see it."
                      : `${String(unread)} notices could not be read. Update Grove to see them.`
                  }
                />
              </DataRow>
            ) : null}
          </DataList>
        )}
        {notices.data?.next ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setAfter(notices.data.next);
            }}
          >
            Older notices
          </Button>
        ) : null}
        {after !== null ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setAfter(null);
            }}
          >
            Newest notices
          </Button>
        ) : null}
      </ScrollArea>
    </section>
  );
}
