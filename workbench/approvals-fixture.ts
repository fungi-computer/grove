import { approvals } from "@fungi.computer/agar/approvals";
import type { ApprovalView, Approvals } from "@fungi.computer/approvals";
import { createGroveFixture, type GroveScenario } from "./fixtures.js";

/** Real Grove frame and Inbox transport, with a member-bound approval capability. */
export function createApprovalsFixture(
  scenario: GroveScenario = "inbox",
  openRequest: Parameters<typeof createGroveFixture>[1] = null,
) {
  const fixture = createGroveFixture(scenario, openRequest, [], "ready");
  const now = Date.now();
  const records = [
    ["fern", "Fern", "my-site", "discord"],
    ["maker", "Maker", "studio", "web"],
    ["librarian", "Librarian", "field-notes", "discord"],
  ].map(([agentId, displayName, site, source], index): ApprovalView => ({
    record: {
      recordId: String(index + 1).repeat(64),
      requester: {
        principalId: agentId,
        agentId,
        sessionId: `channel-${agentId}`,
        displayName,
      },
      module: "git.team.apps",
      operation: "site.publish",
      access: "write",
      description: {
        title: `Publish ${site}`,
        source: { kind: "channel", provider: source },
        subject: {
          origin: "app",
          displayName,
          operationLabel: `Publish ${site}`,
        },
        fields: [
          { label: "Site", value: site },
          { label: "Visibility", value: "public" },
          { label: "Files", value: "12 files, 4 KB" },
        ],
        summary:
          "12 files, 4 KB. Publishes the captured Site as public. Anyone with its URL can view it.",
        inputBytes: 2,
        inputSha256: "a".repeat(64),
      },
      authorityFence: "fixture",
      reversibility: "irreversible-external",
      state: "pending",
      by: null,
      reason: null,
      requestedAt: now - (index + 1) * 120_000,
      expiresAt: now + 86_400_000,
      updatedAt: now,
      revision: 1,
    },
    inputJson: "{}",
    canAnswer: true,
    canSetAutoApprove: true,
  }));
  const fullAccess = new Set<string>();
  const handle: Approvals = {
    list: () =>
      Promise.resolve({
        items: records.filter((view) => view.record.state === "pending"),
        nextCursor: null,
      }),
    get: ({ recordId }) =>
      Promise.resolve(
        records.find((view) => view.record.recordId === recordId) ?? null,
      ),
    answer: ({ recordId, expectedRevision, decision }) => {
      const view = records.find((view) => view.record.recordId === recordId);
      if (!view)
        return Promise.resolve({ kind: "refused", reason: "not-found" });
      if (view.record.state !== "pending")
        return Promise.resolve({ kind: "refused", reason: "already-answered" });
      if (view.record.revision !== expectedRevision)
        return Promise.resolve({ kind: "refused", reason: "stale-revision" });
      const updated: ApprovalView = {
        ...view,
        record: {
          ...view.record,
          state: decision === "approve" ? "approved" : "denied",
          revision: view.record.revision + 1,
          by: { kind: "human", memberId: "owner" },
        },
      };
      records[records.indexOf(view)] = updated;
      return Promise.resolve({ kind: "answered", view: updated });
    },
    setAutoApprove: () =>
      Promise.resolve({ kind: "refused", reason: "not-eligible" }),
    getFullAccess: ({ agentId }) =>
      Promise.resolve({
        agentId,
        enabled: fullAccess.has(agentId),
        exceptions: [],
        canSet: true,
      }),
    setFullAccess: ({ agentId, enabled }) => {
      if (enabled) fullAccess.add(agentId);
      else fullAccess.delete(agentId);
      return Promise.resolve({
        kind: "updated",
        state: { agentId, enabled, exceptions: [], canSet: true },
      });
    },
  };
  fixture.capabilities.provide(approvals, handle);
  return { ...fixture, handle };
}
