import type { AppRoot } from "@fungi.computer/agar";
import { Suspense, useEffect, useState } from "react";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@fungi.computer/caps/components/tabs";
import { TeamApprovals, useTeamApprovals } from "./team-approvals.js";
import { useStore } from "@fungi.computer/agar/react";
import { PaneLoading } from "./pane-loading.js";
import type { InboxServices } from "./conversation.js";
import { lazyGroveModule, ModuleLoadBoundary } from "./lost-module.js";

// The window's Agents, Conversations and dialogs load as their own chunk, so
// the first paint is the loading state rather than the whole UI.
const InboxApp = lazyGroveModule(async () => {
  const module = await import("./inbox.js");
  return module.InboxApp;
});

export type GroveAppProps = Readonly<{
  connection: AppRoot | null;
  services?: InboxServices;
}>;

/** The Grove window: the one frame every launch of Grove draws. */
export function GroveApp(props: GroveAppProps): React.JSX.Element {
  const [tab, setTab] = useState("inbox");
  const state = useTeamApprovals(props.connection);
  const openRequest = useStore(props.connection?.context)?.openRequest;
  useEffect(() => {
    setTab("inbox");
  }, [openRequest]);
  return (
    <Tabs
      value={state.allowed ? tab : "inbox"}
      onValueChange={setTab}
      className="flex h-full min-h-0 flex-col bg-base-200 text-base-content"
    >
      {state.allowed ? (
        <TabsList
          aria-label="Grove views"
          className="h-8 flex-none border-b border-base-300 px-2"
        >
          <TabsTrigger
            value="inbox"
            className="h-8 text-sm aria-[selected=false]:before:hidden"
          >
            Inbox
          </TabsTrigger>
          <TabsTrigger
            value="approvals"
            className="h-8 text-sm aria-[selected=false]:before:hidden"
          >
            Approvals
            {state.items.length > 0
              ? ` ${String(state.items.length)}${state.query.hasNextPage ? "+" : ""}`
              : ""}
          </TabsTrigger>
        </TabsList>
      ) : null}
      <TabsContent value="inbox" forceMount className="!mt-0 min-h-0 flex-1">
        <ModuleLoadBoundary>
          <Suspense fallback={<PaneLoading />}>
            <InboxApp
              connection={props.connection}
              {...(props.services === undefined
                ? {}
                : { services: props.services })}
            />
          </Suspense>
        </ModuleLoadBoundary>
      </TabsContent>
      <TabsContent
        value="approvals"
        className="!mt-0 flex min-h-0 flex-1 flex-col"
      >
        {props.connection && state.allowed ? (
          <ModuleLoadBoundary>
            <Suspense fallback={<PaneLoading />}>
              <TeamApprovals connection={props.connection} state={state} />
            </Suspense>
          </ModuleLoadBoundary>
        ) : null}
      </TabsContent>
    </Tabs>
  );
}
