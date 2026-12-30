import { useMemberInbox } from "@fungi.computer/agar/inbox-query";
import type { AppRoot } from "@fungi.computer/agar";
import {
  agentExtensions,
  agentList,
  agentInstructions,
  agentManage,
  agentSessionRead,
  agentSessionWrite,
  agentToolPolicy,
  archiveAppAgent,
  createAppAgent,
  listArchivedAppAgents,
  listAppAgentComputers,
  readAppAgentInstructions,
  renameAppAgent,
  restoreAppAgent,
  setAppAgentInstructions,
  setAppAgentAvatar,
  type AppAgent,
  type AppAgentAvatarInput,
  type AppAgentCreateInput,
  type AppAgentExtensions,
  type AppAgentExtensionsResult,
  type AppAgentInstructions,
  type AppAgentToolPolicyStatus,
} from "@fungi.computer/agar/agents";
import { approvals } from "@fungi.computer/agar/approvals";
import type { FullAccessState } from "@fungi.computer/approvals";
import { capabilityQuery, queryKeys } from "@fungi.computer/agar/query";
import type { LaterMemberInboxSession } from "@fungi.computer/agar/inbox";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useInstructionsEditing } from "./agent-instructions-editing.js";

const noAgents: readonly AppAgent[] = [];
/**
 * The Agents, for their names. Opening a window again can give it another
 * Computer, which starts a new read: the last answer stays until that one is
 * there. An App that may no longer list Agents reads nothing, and shows none.
 */
function useKnownAgents(
  app: AppRoot | null,
  {
    data,
    isLoading,
  }: Readonly<{ data?: readonly AppAgent[] | undefined; isLoading: boolean }>,
): readonly AppAgent[] {
  const surfaceId = app?.identity.surfaceId ?? null;
  const [held, setHeld] = useState({ surfaceId, agents: noAgents });
  if (data === undefined)
    return isLoading && held.surfaceId === surfaceId ? held.agents : noAgents;
  if (held.surfaceId !== surfaceId || held.agents !== data)
    setHeld({ surfaceId, agents: data });
  return data;
}

/** The host owns directory and inbox data; Query owns their shared lifetime. */
function useConversationData(app: AppRoot | null) {
  const canRead =
    app?.capabilities.has(agentSessionRead) === true ||
    app?.capabilities.has(agentSessionWrite) === true;
  const feed = useMemberInbox(canRead ? app : null);
  const inbox = app && !canRead ? { ...feed, status: "live" as const } : feed;
  const directoryKey = queryKeys.of(app, "agents");
  const directory = useQuery({
    ...capabilityQuery(app, agentList, directoryKey, (handle) => handle.list()),
    enabled: app?.capabilities.has(agentList) === true,
  });
  const { refetch } = directory;
  const previousActivity = useRef<{ app: AppRoot; key: string } | null>(null);
  // An Agent can change its own identity during a turn, and a turn ends in a
  // Session state change. The Inbox's pushed state transitions refresh the same
  // directory Query a person's rename updates; no second cache or polling.
  // The first Inbox snapshot can already be past an identity signal that
  // arrived after the directory read. Refresh once both initial reads settle,
  // including when the old directory response arrives last. A Session's
  // activity time moves with every message and cannot change an
  // Agent's identity, so it is not part of the key. The app contract exposes no
  // directory revision to key on instead.
  useEffect(() => {
    if (app === null || !directory.isSuccess || inbox.status !== "live") return;
    const sessions = inbox.items.filter(
      (item): item is LaterMemberInboxSession => !("kind" in item),
    );
    const key = JSON.stringify(
      sessions.map((item) => [item.agentId, item.sessionId, item.state]),
    );
    const changed =
      previousActivity.current?.app !== app ||
      previousActivity.current.key !== key;
    previousActivity.current = { app, key };
    const knownAgents = new Set(directory.data.map((agent) => agent.agentId));
    if (changed || sessions.some((item) => !knownAgents.has(item.agentId)))
      void refetch();
  }, [
    app,
    directory.isSuccess,
    directory.data,
    inbox.status,
    inbox.items,
    refetch,
  ]);
  return { agents: useKnownAgents(app, directory), directory, inbox };
}

/** The full window also owns Agent creation and identity editing. */
export function useInboxData(app: AppRoot | null) {
  const { agents, directory, inbox } = useConversationData(app);
  const client = useQueryClient();
  const directoryKey = queryKeys.of(app, "agents");
  // The Team Computers New Agent offers, newest first; null when the host
  // makes no creation-time Computer choice.
  const computerChoicesKey = queryKeys.of(app, "agent-computers");
  const computerChoices = useQuery({
    ...capabilityQuery(app, agentManage, computerChoicesKey, () => {
      if (!app) throw new Error("No App connection");
      return listAppAgentComputers(app.capabilities);
    }),
    enabled: app?.capabilities.has(agentManage) === true,
  });
  const createAgent = useMutation({
    mutationFn: (intent: AppAgentCreateInput) => {
      if (!app) throw new Error("No App connection");
      return createAppAgent(app.capabilities, intent);
    },
    onMutate: () => ({ directoryKey }),
    onSettled: (_agent, _error, intent) => {
      // A new Computer joins the Team's list for the next Agent.
      if (intent.computer === "new")
        void client.invalidateQueries({ queryKey: computerChoicesKey });
    },
    onSuccess: (agent, _intent, context) => {
      client.setQueryData<readonly AppAgent[]>(
        context.directoryKey,
        (previous = []) =>
          previous.some((item) => item.agentId === agent.agentId)
            ? previous
            : [...previous, agent],
      );
    },
  });
  const renameAgent = useMutation({
    mutationFn: (intent: { agentId: string; name: string }) => {
      if (!app) throw new Error("No App connection");
      return renameAppAgent(app.capabilities, intent);
    },
    onSuccess: (agent) => {
      client.setQueryData<readonly AppAgent[]>(directoryKey, (previous = []) =>
        previous.map((item) => (item.agentId === agent.agentId ? agent : item)),
      );
    },
  });
  const setAgentAvatar = useMutation({
    mutationFn: (intent: AppAgentAvatarInput) => {
      if (!app) throw new Error("No App connection");
      return setAppAgentAvatar(app.capabilities, intent);
    },
    onSuccess: (agent) => {
      client.setQueryData<readonly AppAgent[]>(directoryKey, (previous = []) =>
        previous.map((item) => (item.agentId === agent.agentId ? agent : item)),
      );
    },
  });
  const archivedKey = queryKeys.of(app, "archived-agents");
  const archiveAgent = useMutation({
    mutationFn: ({ agentId }: { agentId: string }) => {
      if (!app) throw new Error("No App connection");
      return archiveAppAgent(app.capabilities, { agentId });
    },
    onSuccess: (result, { agentId }) => {
      if ("refused" in result) return;
      client.setQueryData<readonly AppAgent[]>(directoryKey, (previous = []) =>
        previous.filter((item) => item.agentId !== agentId),
      );
      void client.invalidateQueries({ queryKey: archivedKey });
    },
  });
  const restoreAgent = useMutation({
    mutationFn: ({ agentId }: { agentId: string }) => {
      if (!app) throw new Error("No App connection");
      return restoreAppAgent(app.capabilities, { agentId });
    },
    onSuccess: async (result, { agentId }) => {
      if ("refused" in result) return;
      client.setQueryData<readonly AppAgent[]>(archivedKey, (previous) =>
        previous?.filter((item) => item.agentId !== agentId),
      );
      await client.invalidateQueries({ queryKey: directoryKey });
    },
  });
  return {
    agents,
    directory,
    inbox,
    computerChoices,
    createAgent,
    renameAgent,
    setAgentAvatar,
    archiveAgent,
    restoreAgent,
  };
}

/** The archived Agents, read only while somebody looks at them. */
export function useArchivedAgents(app: AppRoot | null, open: boolean) {
  return useQuery({
    ...capabilityQuery(
      app,
      agentList,
      queryKeys.of(app, "archived-agents"),
      () => {
        if (!app) throw new Error("No App connection");
        return listArchivedAppAgents(app.capabilities);
      },
    ),
    enabled: open && app?.capabilities.has(agentList) === true,
  });
}

/** Whether the open Agent's App-tool policy still awaits the owner's approval. */
export function useAgentToolPolicy(
  app: AppRoot | null,
  agentId: string | null,
) {
  const client = useQueryClient();
  const canRead = app?.capabilities.has(agentToolPolicy) === true;
  const statusKey = queryKeys.of(app, "agent-tool-policy", agentId ?? "none");
  const status = useQuery({
    ...capabilityQuery(app, agentToolPolicy, statusKey, (handle) =>
      agentId === null ? Promise.resolve(null) : handle.status({ agentId }),
    ),
    enabled: canRead && agentId !== null,
  });
  const approve = useMutation({
    mutationFn: (input: {
      agentId: string;
      expectedRevision: string | null;
    }) => {
      if (!app) throw new Error("No App connection");
      return app.capabilities.require(agentToolPolicy).approve({
        agentId: input.agentId,
        level: "write",
        expectedRevision: input.expectedRevision,
      });
    },
    onSuccess: (result) => {
      if (!("error" in result))
        client.setQueryData<AppAgentToolPolicyStatus>(statusKey, result);
    },
  });
  return { canRead, status, approve };
}

/** The hosted extensions on the open Agent: what is attached and what its owner could attach. */
export function useAgentExtensions(
  app: AppRoot | null,
  agentId: string | null,
) {
  const client = useQueryClient();
  const canUse = app?.capabilities.has(agentExtensions) === true;
  const key = queryKeys.of(app, "agent-extensions", agentId ?? "none");
  const read = useQuery({
    ...capabilityQuery(app, agentExtensions, key, (handle) =>
      agentId === null ? Promise.resolve(null) : handle.list({ agentId }),
    ),
    enabled: canUse && agentId !== null,
  });
  const change = useMutation({
    mutationFn: (input: {
      agentId: string;
      installationId: string;
      kind: "attach" | "detach";
    }): Promise<AppAgentExtensionsResult> => {
      if (!app) throw new Error("No App connection");
      const handle = app.capabilities.require(agentExtensions);
      const { agentId: id, installationId } = input;
      return input.kind === "attach"
        ? handle.attach({ agentId: id, installationId })
        : handle.detach({ agentId: id, installationId });
    },
    onSuccess: (result, input) => {
      // A refusal changes nothing; the list stays as the host last read it.
      if (!("error" in result))
        client.setQueryData<AppAgentExtensions | null>(
          queryKeys.of(app, "agent-extensions", input.agentId),
          result,
        );
    },
  });
  return { canUse, read, change };
}

/** One Agent's Sessions and their states: it changes when a turn starts or ends. */
export function agentTurns(
  items: ReturnType<typeof useMemberInbox>["items"],
  agentId: string | null,
): string {
  return items
    .flatMap((item) =>
      "kind" in item || item.agentId !== agentId
        ? []
        : [`${item.sessionId}:${item.state}`],
    )
    .sort()
    .join(" ");
}

/**
 * The AGENTS.md on the open Agent's Home Computer, readable and savable by its
 * owner. No Computer state is pushed to a page, so a read that failed is made
 * again when a turn of this Agent starts or ends (`turns`, from the pushed
 * Inbox) and when the person comes back to the window; it is never polled.
 */
export function useAgentInstructions(
  app: AppRoot | null,
  agentId: string | null,
  turns: string,
) {
  const client = useQueryClient();
  const canUse = app?.capabilities.has(agentInstructions) === true;
  const key = queryKeys.of(app, "agent-instructions", agentId ?? "none");
  const read = useQuery({
    ...capabilityQuery(app, agentInstructions, key, () => {
      if (!app || agentId === null) throw new Error("No Agent is open");
      return readAppAgentInstructions(app.capabilities, agentId);
    }),
    enabled: canUse && agentId !== null,
    // Only the host's actual repair work needs another read. Missing Home alone
    // is an ordinary choice and never starts a poll.
    refetchInterval: (query) =>
      query.state.data?.homeRepair?.state === "pending" ? 1000 : false,
    refetchOnWindowFocus: (query) => query.state.status === "error",
    // Offline, a paused read or save would wait without a word; let it fail
    // and say why. The read is made again when the connection is back.
    networkMode: "always",
    refetchOnReconnect: true,
  });
  const { refetch } = read;
  useEffect(() => {
    const now = client.getQueryState(
      queryKeys.of(app, "agent-instructions", agentId ?? "none"),
    );
    if (now?.status === "error") void refetch();
  }, [client, app, agentId, turns, refetch]);
  // A read under way clears its error, so the reason is held until a file
  // arrives; otherwise every turn would show "starting" in its place.
  const [held, setHeld] = useState<{ agentId: string | null; error: Error }>();
  const failure =
    read.data !== undefined
      ? null
      : (read.error ?? (held?.agentId === agentId ? held.error : null));
  if (failure !== null && failure !== held?.error)
    setHeld({ agentId, error: failure });
  else if (failure === null && held !== undefined) setHeld(undefined);
  const save = useMutation({
    networkMode: "always",
    mutationFn: (input: {
      agentId: string;
      expectedContent: string | null;
      content: string;
    }) => {
      if (!app) throw new Error("No App connection");
      return setAppAgentInstructions(app.capabilities, input);
    },
    onSuccess: (saved) => {
      client.setQueryData<AppAgentInstructions>(
        queryKeys.of(app, "agent-instructions", saved.agentId),
        saved,
      );
    },
  });
  const editor = useInstructionsEditing(agentId);
  const editing = useRef(editor.editing);
  editing.current = editor.editing;
  useEffect(
    () =>
      app?.window.onRecoverUnsavedText(() => {
        const { opened, draft, over } = editing.current;
        // A deletion is an edit too. Cancel and successful Save close this edit.
        return opened && draft !== null && draft !== (over?.content ?? "")
          ? [{ title: "Agent Instructions", text: draft }]
          : [];
      }),
    [app],
  );
  return { canUse, read, failure, save, ...editor };
}

/**
 * The Computer an Agent works on, for the footer. Opening a window again can
 * give it another Computer and new grants, which clears both answers from the
 * cache: the last complete one stays until they are read again.
 */
export function useAgentComputer(
  agentId: string | null,
  instructions: ReturnType<typeof useAgentInstructions>["read"],
  choices: ReturnType<typeof useInboxData>["computerChoices"],
) {
  const reading = instructions.isLoading || choices.isLoading;
  const computers = choices.data ?? noComputers;
  const home = instructions.data?.home?.name;
  const computerId =
    computers.find((computer) => computer.name === home)?.computerId ?? null;
  const [held, setHeld] = useState({ agentId, computerId, computers });
  if (reading)
    return held.agentId === agentId
      ? { ...held, reading }
      : { agentId, computerId: null, computers, reading };
  if (
    held.agentId !== agentId ||
    held.computerId !== computerId ||
    held.computers !== computers
  )
    setHeld({ agentId, computerId, computers });
  return { agentId, computerId, computers, reading };
}
const noComputers: NonNullable<
  ReturnType<typeof useInboxData>["computerChoices"]["data"]
> = [];

/** One Agent's Full access: whether it is on, and whether this member may change it. */
export function useAgentFullAccess(
  app: AppRoot | null,
  agentId: string | null,
) {
  const client = useQueryClient();
  const canUse = app?.capabilities.has(approvals) === true;
  const key = queryKeys.of(app, "agent-full-access", agentId ?? "none");
  const read = useQuery({
    ...capabilityQuery(app, approvals, key, (handle) =>
      agentId === null
        ? Promise.resolve(null)
        : handle.getFullAccess({ agentId, readsRuleDetails: true }),
    ),
    enabled: canUse && agentId !== null,
  });
  const change = useMutation({
    mutationFn: (input: { agentId: string; enabled: boolean }) => {
      if (!app) throw new Error("No App connection");
      return app.capabilities
        .require(approvals)
        .setFullAccess({ ...input, readsRuleDetails: true });
    },
    onSuccess: (result, input) => {
      // A refusal changes nothing; the state stays as the host last read it.
      if (result.kind === "updated")
        client.setQueryData<FullAccessState | null>(
          queryKeys.of(app, "agent-full-access", input.agentId),
          result.state,
        );
    },
  });
  const askFirst = useMutation({
    mutationFn: ({
      agentId,
      rule: { module, access },
    }: {
      agentId: string;
      rule: FullAccessState["exceptions"][number];
    }) => {
      if (!app) throw new Error("No App connection");
      return app.capabilities.require(approvals).setAutoApprove({
        scope: { agentId },
        family: { module, access },
        enabled: false,
      });
    },
    onSuccess: (_result, { agentId }) =>
      client.invalidateQueries({
        queryKey: queryKeys.of(app, "agent-full-access", agentId),
      }),
  });
  return { canUse, read, change, askFirst };
}
