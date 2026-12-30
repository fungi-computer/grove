import type { AppRoot, AppView } from "@fungi.computer/agar";
import { Suspense, useEffect, useState } from "react";
import { TeamApprovals, useTeamApprovals } from "./team-approvals.js";
import { useStore } from "@fungi.computer/agar/react";
import { PaneLoading } from "./pane-loading.js";
import type { InboxServices } from "./conversation.js";
import { lazyGroveModule, ModuleLoadBoundary } from "./lost-module.js";
import { GroveViews, type GroveView } from "./grove-views.js";

// The window's Agents, Conversations and dialogs load as their own chunk, so
// the first paint is the loading state rather than the whole UI.
const InboxApp = lazyGroveModule(async () => {
  const [{ InboxApp }, { DraftMirrorProvider }] = await Promise.all([
    import("./inbox.js"),
    import("./draft-mirror-provider.js"),
  ]);
  // One mirror across all Inbox routes, retained while Approvals hides it.
  return function InboxWithDrafts(props: GroveAppProps) {
    return (
      <DraftMirrorProvider connection={props.connection}>
        <InboxApp {...props} />
      </DraftMirrorProvider>
    );
  };
});

const BehindNotice = lazyGroveModule(async () => {
  const { BehindNotice } = await import("./behind-notice.js");
  return BehindNotice;
});

export type GroveAppProps = Readonly<{
  connection: AppRoot | null;
  services?: InboxServices;
}>;

type EditableView = { -readonly [Key in keyof AppView]: AppView[Key] };

/** The Grove window: its host draws the only view-switching row. */
export function GroveApp(props: GroveAppProps): React.JSX.Element {
  const [selected, setSelected] = useState<GroveView>("inbox");
  const state = useTeamApprovals(props.connection);
  const openRequest = useStore(props.connection?.context)?.openRequest;
  useEffect(() => {
    setSelected("inbox");
  }, [openRequest]);
  const value = state.allowed ? selected : "inbox";
  const items: AppView[] = [];
  if (state.allowed) {
    const approval: EditableView = {
      id: "approvals",
      label: "Approvals",
    };
    if (state.items.length > 0) approval.count = state.items.length;
    if (state.query.hasNextPage) approval.hint = "More requests are available";
    items.push({ id: "inbox", label: "Inbox" }, approval);
  }
  return (
    <GroveViews.Provider
      value={{
        items,
        value,
        select: (id) => {
          if (id === "inbox" || (state.allowed && id === "approvals"))
            setSelected(id);
        },
      }}
    >
      <div className="flex h-full min-h-0 flex-col bg-base-200 text-base-content">
        {state.behind ? (
          <ModuleLoadBoundary>
            <Suspense fallback={null}>
              <BehindNotice />
            </Suspense>
          </ModuleLoadBoundary>
        ) : null}
        {/* The mounted Inbox retains drafts and history while Approvals is shown. */}
        <div
          hidden={value !== "inbox"}
          className={`${value === "inbox" ? "flex" : "hidden"} min-h-0 flex-1 flex-col`}
        >
          <ModuleLoadBoundary>
            <Suspense fallback={<PaneLoading />}>
              <InboxApp {...props} />
            </Suspense>
          </ModuleLoadBoundary>
        </div>
        {value === "approvals" && props.connection && state.allowed ? (
          <ModuleLoadBoundary>
            <Suspense fallback={<PaneLoading />}>
              <TeamApprovals connection={props.connection} state={state} />
            </Suspense>
          </ModuleLoadBoundary>
        ) : null}
      </div>
    </GroveViews.Provider>
  );
}
