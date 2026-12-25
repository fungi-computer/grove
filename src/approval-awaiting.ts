import { approvals } from "@fungi.computer/agar/approvals";
import { failureMessage } from "@fungi.computer/agar/errors";
import type { CapabilityDirectory } from "@fungi.computer/agar";
import { sessionKey } from "./inbox-identity.js";
import { useEffect, useRef, useState } from "react";

/** How often a running tool call is asked what it is waiting on. */
const POLL_MS = 2000;
/**
 * How often an open conversation looks when nothing reports a running call.
 * Whether live activity marks a call that waits on a person as running depends
 * on the rail that runs the Agent (a run on a celld exec shard never found its
 * approval while this signal gated the poll), so an open conversation must
 * still find its approval, only more slowly.
 */
const IDLE_POLL_MS = 5000;

/** How many failed reads in a row are told to the person. */
export const UNREAD_AFTER = 3;

/** The directories whose failing list the person has already been told about. */
const toldUnlisted = new WeakSet<CapabilityDirectory>();

/**
 * Count one poller's failed lists, and tell the person once however many
 * pollers share the directory. A list that answers starts over.
 */
function unlistedReporter(
  directory: CapabilityDirectory,
  tell: ((cause: unknown) => void) | undefined,
) {
  let failures = 0;
  return {
    listed() {
      failures = 0;
      toldUnlisted.delete(directory);
    },
    failed(cause: unknown) {
      failures += 1;
      if (failures < UNREAD_AFTER || !tell || toldUnlisted.has(directory))
        return;
      toldUnlisted.add(directory);
      tell(cause);
    },
  };
}

/** What the person reads when the pending approvals cannot be listed. */
export const unlistedMessage = (cause: unknown): string =>
  `${failureMessage("Pending approvals could not be loaded", cause)} Grove keeps trying.`;

/**
 * The records this Session has parked for a person. A write that needs
 * approval ends its call at once, so no tool result names its record: the
 * owner lists the pending records every few seconds while the conversation is
 * open, faster while any call is running. A card stays until it is answered,
 * withdrawn with its Session or expired; it never depends on a live call.
 */
export function useWaitingRecordIds(
  capabilities: CapabilityDirectory | undefined,
  agentId: string,
  sessionId: string,
  running: boolean,
  /** Called after every list that answered. */
  onListed?: () => void,
  /** The list keeps failing. */
  onUnlisted?: (cause: unknown) => void,
): readonly string[] {
  const [ids, setIds] = useState<readonly string[]>([]);
  // A change of pace restarts the poll, never the count of its failures.
  const reporter = useRef<ReturnType<typeof unlistedReporter> | null>(null);
  useEffect(() => {
    reporter.current = capabilities
      ? unlistedReporter(capabilities, onUnlisted)
      : null;
  }, [capabilities, onUnlisted]);
  useEffect(() => {
    if (capabilities === undefined) {
      setIds([]);
      return;
    }
    const directory = capabilities;
    let active = true;
    async function read() {
      // A Team that did not give Grove its approvals has none to wait for. The
      // permission can change while the chat is open, so each poll asks.
      if (!directory.has(approvals)) {
        setIds((current) => (current.length === 0 ? current : []));
        return;
      }
      try {
        const page = await directory
          .require(approvals)
          .list({ state: "pending", limit: 100, readsFingerprint: true });
        const next = page.items
          .filter(
            (view) =>
              view.record.requester.agentId === agentId &&
              view.record.requester.sessionId === sessionId,
          )
          .map((view) => view.record.recordId);
        if (!active) return;
        reporter.current?.listed();
        setIds((current) => (current.join() === next.join() ? current : next));
        onListed?.();
      } catch (cause) {
        console.warn("Grove could not list pending approvals", cause);
        if (active) reporter.current?.failed(cause);
      }
    }
    void read();
    const timer = setInterval(
      () => void read(),
      running ? POLL_MS : IDLE_POLL_MS,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [capabilities, agentId, sessionId, running, onListed]);
  return ids;
}

/**
 * Which conversations have an approval parked for a person, so a conversation
 * that is not open still shows it is waiting. Read every few seconds while the
 * list is on screen; a failed read keeps the last answer.
 */
export function useAwaitingApprovalSessions(
  capabilities: CapabilityDirectory | undefined,
  /** The list keeps failing. */
  onUnlisted?: (cause: unknown) => void,
): ReadonlySet<string> {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!capabilities?.has(approvals)) {
      setKeys(new Set());
      return;
    }
    const directory = capabilities;
    const reporter = unlistedReporter(directory, onUnlisted);
    let active = true;
    async function read() {
      try {
        const page = await directory
          .require(approvals)
          .list({ state: "pending", limit: 100, readsFingerprint: true });
        reporter.listed();
        const next = new Set(
          page.items.flatMap((view) => {
            const { agentId, sessionId } = view.record.requester;
            return view.canAnswer && agentId !== null && sessionId !== null
              ? [sessionKey(agentId, sessionId)]
              : [];
          }),
        );
        if (active)
          setKeys((current) =>
            [...current].sort().join() === [...next].sort().join()
              ? current
              : next,
          );
      } catch (cause) {
        console.warn("Grove could not list pending approvals", cause);
        if (active) reporter.failed(cause);
      }
    }
    void read();
    const timer = setInterval(() => void read(), IDLE_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [capabilities, onUnlisted]);
  return keys;
}
