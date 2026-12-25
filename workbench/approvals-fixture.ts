import { approvals } from "@fungi.computer/agar/approvals";
import type { ApprovalView, Approvals } from "@fungi.computer/approvals";
import { createGroveFixture, type GroveScenario } from "./fixtures.js";

/** Real Grove frame and Inbox transport, with a member-bound approval capability. */
export function createApprovalsFixture(
  scenario: GroveScenario = "inbox",
  openRequest: Parameters<typeof createGroveFixture>[1] = null,
  publication?: "site" | "fork",
) {
  const fixture = createGroveFixture(scenario, openRequest, [], "ready");
  const now = Date.now();
  const rows = publication
    ? [["gardener", "Gardener", "field-notes", "web"]]
    : [
        ["fern", "Fern", "my-site", "discord"],
        ["maker", "Maker", "studio", "web"],
        ["librarian", "Librarian", "field-notes", "discord"],
      ];
  const fork = publication === "fork";
  const records = rows.map(
    ([agentId, displayName, site, source], index): ApprovalView => {
      const inputJson = JSON.stringify(
        fork
          ? {
              kind: "app",
              input: {
                authority: { kind: "agent" },
                action: "fork",
                requestId: "fork-field-notes",
                platformAppId: "app_field_notes",
              },
            }
          : {
              kind: "site",
              input: {
                requestId: `publish-${site}`,
                name: site,
                intentDigest: `sha256:${"b".repeat(64)}`,
                visibility: "public",
                bundle: {
                  kind: "static",
                  files: [
                    {
                      path: "index.html",
                      digest: `sha256:${"c".repeat(64)}`,
                      byteLength: 4096,
                    },
                  ],
                },
              },
            },
      );
      return {
        record: {
          recordId: String(index + 1).repeat(64),
          requester: {
            principalId: agentId,
            agentId,
            sessionId: publication ? "gardener-1" : `channel-${agentId}`,
            displayName,
          },
          module: "git.team.apps",
          operation: fork ? "apps.fork" : "sites.publish",
          access: "write",
          description: {
            title: fork ? "Fork an App" : `Publish ${site}`,
            source: publication
              ? { kind: "session" }
              : { kind: "channel", provider: source },
            subject: {
              origin: "host",
              displayName,
              operationLabel: fork ? "Fork an App" : `Publish ${site}`,
            },
            fields: fork
              ? [{ label: "App", value: "Field notes" }]
              : [
                  { label: "Site", value: site },
                  { label: "Visibility", value: "public" },
                  { label: "Files", value: "1 file, 4 KB" },
                ],
            summary: fork
              ? "Creates a Team-owned App fork and repository."
              : "Publishes the captured Site as public. Anyone with its URL can view it.",
            inputBytes: new TextEncoder().encode(inputJson).byteLength,
            inputSha256: "a".repeat(64),
          },
          authorityFence: "fixture",
          reversibility: fork ? "reversible" : "irreversible-external",
          state: "pending",
          by: null,
          reason: null,
          requestedAt: now - (index + 1) * 120_000,
          expiresAt: now + 86_400_000,
          updatedAt: now,
          revision: 1,
        },
        inputJson,
        canAnswer: true,
        canSetAutoApprove: true,
        fingerprint: String(index + 1).repeat(64),
      };
    },
  );
  const standingPermissionCalls: unknown[] = [];
  const standingPermissionListeners = new Set<() => void>();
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
    answer: ({ recordId, expectedRevision, decision, fingerprint }) => {
      const view = records.find((view) => view.record.recordId === recordId);
      if (!view)
        return Promise.resolve({ kind: "refused", reason: "not-found" });
      if (view.record.state !== "pending")
        return Promise.resolve({ kind: "refused", reason: "already-answered" });
      if (
        view.record.revision !== expectedRevision ||
        (decision === "approve" && fingerprint !== view.fingerprint)
      )
        return Promise.resolve({ kind: "refused", reason: "stale-revision" });
      const updated: ApprovalView = {
        ...view,
        fingerprint: null,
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
    setAutoApprove: (input) => {
      standingPermissionCalls.push(input);
      for (const listener of standingPermissionListeners) listener();
      return Promise.resolve({ kind: "refused", reason: "not-eligible" });
    },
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
  return {
    ...fixture,
    handle,
    standingPermissionCalls,
    subscribeStandingPermission(listener: () => void) {
      standingPermissionListeners.add(listener);
      return () => {
        standingPermissionListeners.delete(listener);
      };
    },
  };
}
