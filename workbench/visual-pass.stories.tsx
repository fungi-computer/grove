import { useMemo, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import { channelsRead } from "@fungi.computer/agar/channels";
import { issueIndexRead } from "@fungi.computer/agar/issues";
import { IconCheckbox } from "@fungi.computer/caps/components/icon-checkbox";
import { seededAvatar, type Avatar } from "@fungi.computer/sprite/avatar";
import { useWorkbenchStatusBar } from "./status-bar.fixture.js";
import { InboxApp } from "../src/inbox.js";
import { AgentAvatarPicker } from "../src/agent-avatar-picker.js";
import { createGroveFixture } from "./fixtures.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Grove visual pass" };

/** A successful empty host read, with both rail destinations available. */
export function EmptyInbox() {
  const [fixture] = useState(() => {
    const fixture = createGroveFixture("inbox");
    fixture.capabilities.provide(channelsRead, {
      list: () => Promise.resolve({ websites: [] }),
      conversations: () => Promise.resolve({ conversations: [] }),
    });
    fixture.capabilities.provide(issueIndexRead, {
      list: () => Promise.resolve([]),
      status: () => Promise.resolve({ snapshot: null, validation: null }),
    });
    return fixture;
  });
  const [client] = useState(createQueryClient);
  const { status, bar } = useWorkbenchStatusBar();
  const connection = useMemo(
    () =>
      fixture.connection === null
        ? null
        : {
            ...fixture.connection,
            ui: { ...fixture.connection.ui, ...status },
          },
    [fixture.connection, status],
  );
  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <QueryClientProvider client={client}>
        <div className="min-h-0 flex-1">
          <InboxApp connection={connection} services={fixture.services} />
        </div>
        {bar}
      </QueryClientProvider>
    </div>
  );
}

/** A real non-preset Agent color must leave every palette radio unselected. */
export function Palette() {
  const [value, setValue] = useState<Avatar>(() => ({
    ...seededAvatar("shiitake"),
    appearance: { cap: "#123456", capSpot: "#654321" },
  }));
  return (
    <div className="grid gap-md p-md">
      <h1>Edit Agent</h1>
      <AgentAvatarPicker value={value} onChange={setValue} disabled={false} />
      <IconCheckbox
        label="Some permissions selected"
        indeterminate
        icon={<span>Read</span>}
      />
    </div>
  );
}
