import type { Story, StoryDefault } from "@ladle/react";
import { useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import { GroveApp } from "../src/grove-app.js";
import { createApprovalsFixture } from "./approvals-fixture.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Grove approvals" } satisfies StoryDefault;
export const Team: Story = () => {
  const [fixture] = useState(createApprovalsFixture);
  const [client] = useState(createQueryClient);
  return (
    <div className="h-[100dvh] w-full">
      <QueryClientProvider client={client}>
        <GroveApp connection={fixture.connection} services={fixture.services} />
      </QueryClientProvider>
    </div>
  );
};
