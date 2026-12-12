import type { AppRoot } from "@fungi.computer/agar";
import { Suspense } from "react";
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
  return (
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
  );
}
