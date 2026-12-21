import type { StoryDefault } from "@ladle/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { mountApp } from "@fungi.computer/agar-browser/react";
import { createQueryClient } from "@fungi.computer/agar/query";
import { GroveApp } from "../src/grove-app.js";
import { createGroveFixture, type GroveScenario } from "./fixtures.js";
import { useWorkbenchStatusBar } from "./status-bar.fixture.js";
import { useWorkbenchWindowChrome } from "./window-chrome.fixture.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Grove navigation" } satisfies StoryDefault;

/** The actual App and host footer, including its Inbox/Approvals navigation. */
function Navigation({ scenario }: { scenario: GroveScenario }) {
  const [fixture] = useState(() =>
    createGroveFixture(scenario, null, [], "ready"),
  );
  const { status, bar } = useWorkbenchStatusBar();
  const chrome = useWorkbenchWindowChrome();
  const connection = useMemo(
    () =>
      fixture.connection === null
        ? null
        : {
            ...fixture.connection,
            ui: { ...fixture.connection.ui, ...status },
            window: {
              ...fixture.connection.window,
              navigation: chrome.navigation,
            },
          },
    [fixture, status, chrome.navigation],
  );
  const [queryClient] = useState(createQueryClient);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) throw new Error("Grove navigation mount is missing");
    return mountApp(element, { name: "Grove", queryClient }, () => (
      <GroveApp connection={connection} services={fixture.services} />
    ));
  }, [connection, fixture, queryClient]);
  return (
    <div className="mx-auto flex h-[calc(100dvh-2*var(--spacing-xl))] min-h-96 w-full max-w-[76rem] flex-col">
      {chrome.header}
      <div className="min-h-0 flex-1" ref={root} />
      {bar}
    </div>
  );
}

export const Inbox = () => <Navigation scenario="inbox" />;
export const SlowCompose = () => <Navigation scenario="start-slow-open" />;

export const EmptyCompose = () => <Navigation scenario="conversation-empty" />;
