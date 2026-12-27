import { useEffect, useRef, useState } from "react";
import { mountApp } from "@fungi.computer/agar-browser/react";
import { createQueryClient } from "@fungi.computer/agar/query";
import type { Session } from "@fungi.computer/session-wire";
import { InboxApp } from "../src/inbox.js";
import { admittedPrompts, createGroveFixture } from "./fixtures.js";
import { parkedAnswerSession } from "./parked-answer.fixture.js";
import { useWorkbenchStatusBar } from "./status-bar.fixture.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Setup question" };

/** A new Team's Agent speaks first; setup's one card follows the person's reply. */
export function FreshTeam() {
  const [fixture] = useState(() => {
    admittedPrompts.length = 0;
    const base = createGroveFixture(
      "starter",
      null,
      [],
      "ready",
      undefined,
      false,
      undefined,
      true,
    );
    const sessions = new Map<string, Session>();
    return {
      ...base,
      services: {
        ...base.services,
        createClient: (
          options: Parameters<typeof base.services.createClient>[0],
        ) => {
          const client = base.services.createClient(options);
          return {
            ...client,
            session: (id: string) => {
              let session = sessions.get(id);
              if (!session) {
                session = parkedAnswerSession(client.session(id), {
                  sessionId: id,
                  prompts: () => admittedPrompts.length,
                });
                sessions.set(id, session);
              }
              return session;
            },
          };
        },
      },
    };
  });
  const { status, bar } = useWorkbenchStatusBar();
  const statusRef = useRef(status);
  statusRef.current = status;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || !fixture.connection)
      throw new Error("Fresh Grove frame missing");
    const connection = {
      ...fixture.connection,
      ui: { ...fixture.connection.ui, ...statusRef.current },
    };
    return mountApp(
      root.current,
      { name: "Grove", queryClient: createQueryClient() },
      () => <InboxApp {...fixture} connection={connection} />,
    );
  }, [fixture]);
  return (
    <div className="fixed inset-0 flex min-h-0 flex-col overflow-hidden bg-base-100">
      <div className="min-h-0 flex-1" data-frame="first" ref={root} />
      {bar}
    </div>
  );
}
