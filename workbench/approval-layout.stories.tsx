import { useEffect, useMemo, useState } from "react";
import type { StoryDefault } from "@ladle/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import { approvals } from "@fungi.computer/agar/approvals";
import type { ApprovalView, Approvals } from "@fungi.computer/approvals";
import {
  parseSessionSnapshot,
  type SessionSnapshot,
} from "@fungi.computer/session-wire";
import * as Schema from "effect/Schema";
import {
  goalContract,
  GoalProjection,
} from "@fungi.computer/shiitake-extensions/goal";
import {
  planContract,
  PlanProjection,
} from "@fungi.computer/shiitake-extensions/plan";
import { WindowFrame } from "@fungi.computer/caps/components/window";
import { GroveApp } from "../src/grove-app.js";
import { createApprovalsFixture } from "./approvals-fixture.js";
import { useWorkbenchWindowChrome } from "./window-chrome.fixture.js";
import { useWorkbenchStatusBar } from "./status-bar.fixture.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Approval layout" } satisfies StoryDefault;

/** Real Grove approval, Goal and plan owners inside the host's allocated window. */
export function GoalAndPlan() {
  const [fixture] = useState(() => {
    const base = createApprovalsFixture("timeline", {
      kind: "navigate",
      requestId: "approval-layout",
      params: [
        { key: "agent", value: "gardener" },
        { key: "session", value: "gardener-1" },
      ],
    });
    let open: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      open = resolve;
    });
    const answers: unknown[] = [];
    const view = (original: ApprovalView): ApprovalView => ({
      ...original,
      inputJson: (original.inputJson ?? "").replaceAll(
        "my-site",
        "journey-1798010561448-bfc1e43d-site",
      ),
      record: {
        ...original.record,
        requester: {
          ...original.record.requester,
          agentId: "gardener",
          sessionId: "gardener-1",
          displayName: "Shiitake",
        },
        description: {
          ...original.record.description,
          title: "Publish journey-1798010561448-bfc1e43d-site Site",
          subject: {
            origin: "host",
            displayName: "Shiitake",
            operationLabel: "publish journey-1798010561448-bfc1e43d-site",
          },
          fields: [
            { label: "Site", value: "journey-1798010561448-bfc1e43d-site" },
            { label: "Visibility", value: "public" },
            { label: "Files", value: "1 file, 4 KB" },
          ],
        },
      },
    });
    const handle: Approvals = {
      ...base.handle,
      list: async (input) => {
        await ready;
        const page = await base.handle.list(input);
        return { ...page, items: page.items.slice(0, 1).map(view) };
      },
      get: async (input) => {
        const result = await base.handle.get(input);
        return result === null ? null : view(result);
      },
      answer: (input) => {
        answers.push(input);
        return base.handle.answer(input);
      },
    };
    base.capabilities.provide(approvals, handle);
    const project = (snapshot: SessionSnapshot): SessionSnapshot =>
      parseSessionSnapshot(
        JSON.stringify({
          ...snapshot,
          extensions: {
            ...snapshot.extensions,
            [goalContract.id]: {
              status: "running",
              revision: "sha256:approval-layout-goal",
              value: Schema.encodeSync(GoalProjection)({
                goal: {
                  revision: "approval-layout-goal",
                  objective:
                    "Publish the Field Notes Site and report its public address.",
                  label: "Setup",
                  state: "active",
                  startedAt: Date.now() - 600_000,
                  pauseCause: null,
                },
                ended: [],
                omitted: 0,
              }),
              catalog: {
                protocol: "whistle.catalog/v1",
                commands: [
                  { id: "goal", title: "Goal", category: "Conversation" },
                ],
              },
            },
            [planContract.id]: {
              status: "running",
              revision: "sha256:approval-layout-plan",
              value: Schema.encodeSync(PlanProjection)({
                plan: {
                  steps: [
                    { step: "Prepare the captured Site", status: "completed" },
                    {
                      step: "Publish the folder as the requested public Site and report its address",
                      status: "in_progress",
                    },
                  ],
                },
                history: { nextSequence: 1, omitted: 0, events: [] },
              }),
              catalog: {
                protocol: "whistle.catalog/v1",
                commands: [
                  { id: "plan", title: "Plan", category: "Conversation" },
                ],
              },
            },
          },
        }),
      );
    const services: typeof base.services = {
      ...base.services,
      createClient: (input) => {
        const client = base.services.createClient(input);
        return {
          ...client,
          session: (id) => {
            const session = client.session(id);
            return {
              ...session,
              read: async () => project(await session.read()),
              watch: async (...args) => {
                const watched = await session.watch(...args);
                return { ...watched, snapshot: project(watched.snapshot) };
              },
            };
          },
        };
      },
    };
    return { ...base, services, open, answers };
  });
  useEffect(() => {
    Reflect.set(globalThis, "openLayoutApproval", fixture.open);
    Reflect.set(globalThis, "layoutApprovalAnswers", fixture.answers);
    return () => {
      Reflect.deleteProperty(globalThis, "openLayoutApproval");
      Reflect.deleteProperty(globalThis, "layoutApprovalAnswers");
    };
  }, [fixture]);
  const [client] = useState(createQueryClient);
  const chrome = useWorkbenchWindowChrome();
  const { status, bar } = useWorkbenchStatusBar();
  const connection = useMemo(
    () =>
      fixture.connection === null
        ? null
        : {
            ...fixture.connection,
            window: {
              ...fixture.connection.window,
              navigation: chrome.navigation,
            },
            ui: { ...fixture.connection.ui, ...status },
          },
    [fixture.connection, chrome.navigation, status],
  );
  return (
    <WindowFrame
      data-approval-layout-window
      className="fixed inset-0 flex min-h-0 flex-col overflow-hidden"
    >
      {chrome.header}
      <div className="min-h-0 flex-1">
        <QueryClientProvider client={client}>
          <GroveApp connection={connection} services={fixture.services} />
        </QueryClientProvider>
      </div>
      {bar}
    </WindowFrame>
  );
}
