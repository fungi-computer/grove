import type { StoryDefault } from "@ladle/react";
import { useMemo, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import { createCapabilityRegistry } from "@fungi.computer/agar";
import { agentInstructions, agentManage } from "@fungi.computer/agar/agents";
import { GroveApp } from "../src/grove-app.js";
import { createGroveFixture } from "./fixtures.js";
import { useWorkbenchStatusBar } from "./status-bar.fixture.js";
import { useWorkbenchWindowChrome } from "./window-chrome.fixture.js";
import { parseExtensionJson } from "@fungi.computer/shiitake/extensions";
import {
  parseSessionSnapshot,
  type Session,
  type SessionSnapshot,
} from "@fungi.computer/session-wire";
import {
  GoalCommandInput,
  GoalProjection,
  goalContract,
} from "@fungi.computer/shiitake-extensions/goal";
import * as Schema from "effect/Schema";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Grove conversation layout" } satisfies StoryDefault;

const computerName = "Levi’s development Computer for the courtyard project";

const setupObjective =
  "Finish setting up for you, including your first useful result, a name card and widget approvals.";
const ordinaryObjective = `Plan the courtyard. ${"Keep the agreed planting and access requirements. ".repeat(70)}`;
type GoalExample = "before-setup" | "setup" | "ordinary";

/** Real Grove, Goal and Caps renderers; backend fixtures supply names and history. */
function ConversationLayout({ goal }: { goal?: GoalExample }) {
  const [fixture] = useState(() => {
    const base = createGroveFixture("timeline", {
      kind: "navigate",
      requestId: "conversation-layout",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    });
    if (base.connection === null) throw new Error("Missing fixture connection");
    const capabilities = base.connection.capabilities;
    const manage = capabilities.require(agentManage);
    const instructions = capabilities.require(agentInstructions);
    const registry = createCapabilityRegistry();
    registry.provide(agentManage, {
      ...manage,
      computers: async () => {
        const computers = await manage.computers();
        return computers === null
          ? null
          : computers.map((computer) => ({
              ...computer,
              name:
                computer.computerId === "computer_studio"
                  ? computerName
                  : computer.name,
            }));
      },
    });
    registry.provide(agentInstructions, {
      ...instructions,
      read: async (input) => ({
        ...(await instructions.read(input)),
        home: { name: computerName },
      }),
    });
    const wrapped: typeof capabilities = {
      version: capabilities.version,
      subscribe: (listener) => capabilities.subscribe(listener),
      has: (contract) => registry.has(contract) || capabilities.has(contract),
      require: (contract) =>
        registry.has(contract)
          ? registry.require(contract)
          : capabilities.require(contract),
    };
    const services: typeof base.services = {
      ...base.services,
      createClient: (input) => {
        const client = base.services.createClient(input);
        if (goal === undefined) return client;
        return {
          ...client,
          session: (sessionId) => {
            const session = client.session(sessionId);
            if (sessionId !== "gardener-1") return session;
            let ending:
              | Schema.Schema.Type<typeof GoalProjection>["ended"][number]
              | undefined;
            const project = (snapshot: SessionSnapshot): SessionSnapshot => {
              ending = {
                sequence: 1,
                objective:
                  goal === "ordinary" ? ordinaryObjective : setupObjective,
                outcome: "achieved",
                reason: "Verified every requirement",
                endedAt: Date.parse("2026-12-22T06:00:00Z"),
                afterSequence: Math.max(
                  0,
                  ...snapshot.messages.map((row) => row.sequence),
                ),
              };
              if (goal === "setup") Object.assign(ending, { label: "Setup" });
              return parseSessionSnapshot(
                JSON.stringify({
                  ...snapshot,
                  extensions: {
                    ...snapshot.extensions,
                    [goalContract.id]: {
                      status: "running",
                      revision: "sha256:goal-layout",
                      value: Schema.encodeSync(GoalProjection)({
                        goal: null,
                        ended: [ending],
                        omitted: 0,
                      }),
                      catalog: {
                        protocol: "whistle.catalog/v1",
                        commands: [
                          {
                            id: "goal",
                            title: "Goal",
                            category: "Conversation",
                            description: "View the finished goal",
                          },
                        ],
                      },
                    },
                  },
                }),
              );
            };
            const shown: Session = {
              ...session,
              read: async () => project(await session.read()),
              watch: async (...args) => {
                const watched = await session.watch(...args);
                return { ...watched, snapshot: project(watched.snapshot) };
              },
              extension: (id) =>
                id !== goalContract.id
                  ? session.extension(id)
                  : {
                      call: (command, input) => {
                        const args =
                          Schema.decodeUnknownSync(GoalCommandInput)(input);
                        if (
                          command !== "goal" ||
                          !("action" in args) ||
                          args.action !== "inspect" ||
                          args.sequence !== ending?.sequence
                        )
                          throw new Error(
                            "This fixture provides only the recorded goal's details",
                          );
                        return Promise.resolve(
                          parseExtensionJson(
                            JSON.stringify(
                              args.closed === "close"
                                ? { type: "done" }
                                : {
                                    type: "prompt",
                                    prompt: {
                                      type: "choice",
                                      message:
                                        goal === "setup"
                                          ? "Setup finished"
                                          : "Goal achieved",
                                      body: ending.objective,
                                      bodyLabel: "Goal",
                                      details: [
                                        {
                                          label: "Result",
                                          value: "Verified every requirement",
                                        },
                                      ],
                                      options: [
                                        { value: "close", label: "Close" },
                                      ],
                                    },
                                    next: {
                                      arguments: {
                                        action: "inspect",
                                        sequence: ending.sequence,
                                      },
                                      answer: "closed",
                                    },
                                  },
                            ),
                          ),
                        );
                      },
                    },
            };
            return shown;
          },
        };
      },
    };
    return {
      ...base,
      services,
      connection: { ...base.connection, capabilities: wrapped },
    };
  });
  const [client] = useState(createQueryClient);
  const chrome = useWorkbenchWindowChrome();
  const { status, bar } = useWorkbenchStatusBar();
  const connection = useMemo(
    () => ({
      ...fixture.connection,
      window: { ...fixture.connection.window, navigation: chrome.navigation },
      ui: { ...fixture.connection.ui, ...status },
    }),
    [fixture.connection, chrome.navigation, status],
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
      {bar}
    </div>
  );
}

export const LongComputerName = () => <ConversationLayout />;
export const BeforeSetup = () => <ConversationLayout goal="before-setup" />;
export const SetupFinished = () => <ConversationLayout goal="setup" />;
export const OrdinaryGoal = () => <ConversationLayout goal="ordinary" />;
