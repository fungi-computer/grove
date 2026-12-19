import { parkedAnswerSession } from "./parked-answer.fixture.js";
import { useMemo, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GroveApp } from "../src/grove-app.js";
import { createApprovalsFixture } from "./approvals-fixture.js";
import { useWorkbenchStatusBar } from "./status-bar.fixture.js";
import { QuestionCardFixture } from "../../../packages/parakeet/test/browser/question-card.fixture.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Question dock" };

/** Grove's real App composition, shared by Hub and Oyster, with local host ports. */
export function Grove() {
  const [query] = useState(() => new QueryClient());
  const [fixture] = useState(() => {
    const fixture = createApprovalsFixture();
    fixture.updateOpenRequest({
      kind: "navigate",
      requestId: "question-dock",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    });
    return fixture;
  });
  const { status, bar } = useWorkbenchStatusBar();
  const connection = useMemo(
    () =>
      fixture.connection === null
        ? null
        : {
            ...fixture.connection,
            ui: { ...fixture.connection.ui, ...status },
          },
    [fixture, status],
  );
  const services = useMemo(
    () => ({
      ...fixture.services,
      renderConversation: () => <QuestionCardFixture />,
    }),
    [fixture],
  );
  return (
    <QueryClientProvider client={query}>
      <div
        data-question-window
        className="fixed inset-0 flex min-h-0 flex-col overflow-hidden bg-base-200"
      >
        <header className="flex h-8 shrink-0 items-center border-b border-base-300 px-2">
          Grove
        </header>
        <div data-question-content className="min-h-0 flex-1">
          <GroveApp connection={connection} services={services} />
        </div>
        {bar}
      </div>
    </QueryClientProvider>
  );
}

/** The same owner in another host, with no Grove layout or policy adapter. */
export function Standalone() {
  return (
    <div data-question-window className="fixed inset-0 min-h-0">
      <QuestionCardFixture />
    </div>
  );
}

/** The real Grove conversation owner, with a parked question and its follow-up event feed. */
export function ParkedAnswer() {
  const [query] = useState(() => new QueryClient());
  const [fixture] = useState(() =>
    createApprovalsFixture("inbox", {
      kind: "navigate",
      requestId: "parked-answer",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    }),
  );
  const services = useMemo(
    () => ({
      ...fixture.services,
      createClient: (
        options: Parameters<typeof fixture.services.createClient>[0],
      ) => {
        const client = fixture.services.createClient(options);
        return {
          ...client,
          session: (id: string) => parkedAnswerSession(client.session(id)),
        };
      },
    }),
    [fixture],
  );
  return (
    <QueryClientProvider client={query}>
      <div className="fixed inset-0 min-h-0">
        <GroveApp connection={fixture.connection} services={services} />
      </div>
    </QueryClientProvider>
  );
}
