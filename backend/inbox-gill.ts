import type { RowV1, GillResponse } from "@fungi.computer/gills";
import * as Schema from "effect/Schema";
import { defineAppGill } from "@fungi.computer/agar/gills";
import {
  laterMemberInboxItemSchema,
  memberInboxKey,
} from "@fungi.computer/agar/inbox";
import {
  buildInboxSessionView,
  inboxStatusCopy,
  listedInboxRows,
  unknownRowsCopy,
} from "../src/inbox-model.js";

const page = Schema.Struct({
  items: Schema.Array(Schema.toType(laterMemberInboxItemSchema)).check(
    Schema.isMaxLength(200),
  ),
  next: Schema.NullOr(Schema.String),
  cursor: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
});
const stateTones = {
  needs_you: "warning",
  running: "info",
  errored: "error",
  unknown: "neutral",
} as const;

/** The ordinary listInbox method supplies this projection in the same read frame. */
export const inboxGill = defineAppGill({
  view: "rows",
  id: "inbox",
  title: "Inbox",
  source: "listInbox",
  limit: 200,
  sizes: ["S", "M", "L"],
  watch: { binding: "INBOX" },
  input: ({ after, limit }) => ({ limit, after: after ?? null }),
  rows: (output): GillResponse => {
    const data = Schema.decodeUnknownSync(page, { onExcessProperty: "error" })(
      output,
    );
    const view = buildInboxSessionView(data.items);
    const listed = listedInboxRows(view);
    if (
      listed.length === 0 &&
      view.unavailable.length > 0 &&
      view.unknownRows === 0
    )
      return {
        viewId: "inbox",
        title: "Inbox",
        state: "error",
        rows: [],
        error:
          "Saved conversations couldn't be read. Open Grove to check access and refresh.",
        recovery: { kind: "open" },
      };
    const rows: RowV1[] = listed.map((item) => {
      const row: RowV1 = {
        id: memberInboxKey(item.agentId, item.sessionId),
        title: item.title || "New conversation",
        open: {
          params: [
            { key: "agent", value: item.agentId },
            { key: "session", value: item.sessionId },
          ],
        },
      };
      if (item.state !== "done")
        Object.assign(row, {
          status: {
            label:
              item.state === "needs_you"
                ? "Needs you"
                : inboxStatusCopy[item.state],
            tone: stateTones[item.state],
          },
        } satisfies Pick<RowV1, "status">);
      return item.unseen ? { ...row, tone: "attention" } : row;
    });
    for (const item of view.unavailable)
      rows.push({
        id: memberInboxKey(item.agentId, item.sessionId),
        title: "Conversation unavailable",
        detail: "This saved conversation could not be read",
        status: { label: "Failed", tone: "error" },
      });
    if (view.unknownRows > 0)
      rows.push({
        // A page counts its own rows, so each page has its own line.
        id: `unknown:${data.next?.slice(-256) ?? "end"}`,
        title: unknownRowsCopy(view.unknownRows),
        detail: `Update Grove to see ${view.unknownRows === 1 ? "it" : "them"}.`,
      });
    const continuation = data.next === null ? {} : { next: data.next };
    return rows.length === 0
      ? {
          viewId: "inbox",
          title: "Inbox",
          state: "empty",
          rows: [],
          emptyText:
            "Start a conversation in Grove. Keep up with replies here.",
          action: { kind: "open" },
          ...continuation,
        }
      : {
          viewId: "inbox",
          title: "Inbox",
          state: "full",
          rows,
          ...continuation,
        };
  },
});
