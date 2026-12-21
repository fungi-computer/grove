import { useWorkbenchWindowChrome } from "./window-chrome.fixture.js";
import type { Story, StoryDefault } from "@ladle/react";
import { useMemo, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import { GroveApp } from "../src/grove-app.js";
import { createApprovalsFixture } from "./approvals-fixture.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Grove approvals" } satisfies StoryDefault;
function Frame({
  create = createApprovalsFixture,
}: {
  create?: typeof createApprovalsFixture;
}) {
  const [fixture] = useState(() => create());
  const [client] = useState(createQueryClient);
  const chrome = useWorkbenchWindowChrome();
  const connection = useMemo(
    () =>
      fixture.connection
        ? {
            ...fixture.connection,
            window: {
              ...fixture.connection.window,
              navigation: chrome.navigation,
            },
          }
        : null,
    [fixture.connection, chrome.navigation],
  );
  return (
    <div
      className="flex h-[calc(100dvh-2*var(--spacing-xl))] min-h-0 w-full flex-col"
      data-grove-window
    >
      {chrome.header}
      <div className="min-h-0 flex-1">
        <QueryClientProvider client={client}>
          <GroveApp connection={connection} services={fixture.services} />
        </QueryClientProvider>
      </div>
    </div>
  );
}

export const Team: Story = () => <Frame />;

/** A conversation longer than its window, under the tabs an owner sees. */
export const LongConversation: Story = () => (
  <Frame
    create={() =>
      createApprovalsFixture("timeline", {
        kind: "navigate",
        requestId: "grove-long-conversation",
        params: [
          { key: "agent", value: "gardener" },
          { key: "session", value: "gardener-1" },
        ],
      })
    }
  />
);
