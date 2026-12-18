import type { Story, StoryDefault } from "@ladle/react";
import { useState } from "react";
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
  return (
    <div
      className="h-[calc(100dvh-2*var(--spacing-xl))] w-full"
      data-grove-window
    >
      <QueryClientProvider client={client}>
        <GroveApp connection={fixture.connection} services={fixture.services} />
      </QueryClientProvider>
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
