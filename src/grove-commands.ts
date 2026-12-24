import { registerCatalog, type AppRoot } from "@fungi.computer/agar";
import {
  createWhistle,
  type WhistleCommand,
  type WhistleRuntime,
} from "@fungi.computer/whistle";
import { parseJsonObject } from "@fungi.computer/whistle/wire";
import * as Schema from "effect/Schema";
import { useEffect, useMemo, useRef } from "react";

const draftSchema = Schema.Struct({ text: Schema.String });
const draftInputSchema = parseJsonObject(
  structuredClone(
    Schema.toJsonSchemaDocument(draftSchema, {
      onExcessProperty: "error",
    }).schema,
  ),
);

/** What Grove's own commands do in the live inbox. */
export type GroveCommandActions = Readonly<{
  /** Open the creation dialogs independently of the current conversation. */
  createSession?: (() => void) | undefined;
  createAgent?: (() => void) | undefined;
  /** Start a new conversation with the open conversation's Agent. */
  newConversation: () => void;
  /** Ask the host to show Grove's App permissions. */
  openPermissions: () => void;
  /** Fill an open writable conversation's draft, without sending it. Text the
   * person typed stays above it. */
  setDraft: (text: string) => boolean;
  /**
   * Stop the open conversation's Agent and every Agent it spawned; absent
   * without an open conversation or the host's Stop Agents permission.
   */
  stopAll?: (() => void) | undefined;
}>;

/**
 * Grove's catalog, defined once. Each command opts into its composer, shell
 * palette or Agent projection.
 */
export function groveCommands(
  actions: () => GroveCommandActions,
): readonly WhistleCommand<never>[] {
  return [
    {
      id: "new-conversation",
      title: "New conversation",
      category: "Conversation",
      description: "Start a new conversation with this Agent",
      projections: { slash: { aliases: ["new"], order: 20 }, palette: {} },
      handler: () => {
        actions().newConversation();
      },
    },
    {
      id: "new-session",
      title: "New conversation…",
      category: "Conversation",
      projections: {
        bindings: { values: ["ctrl+n", "<leader>n"] },
        palette: {},
      },
      availability: () =>
        actions().createSession
          ? { status: "available" }
          : {
              status: "unavailable",
              reason: "Wait for Grove to finish opening.",
            },
      handler: () => {
        actions().createSession?.();
      },
    },
    {
      id: "new-agent",
      title: "New Agent…",
      category: "Conversation",
      projections: {
        bindings: { values: ["ctrl+shift+n", "<leader>a"] },
        palette: {},
      },
      availability: () =>
        actions().createAgent
          ? { status: "available" }
          : { status: "unavailable", reason: "Agent creation is unavailable." },
      handler: () => {
        actions().createAgent?.();
      },
    },
    {
      id: "permissions",
      title: "App permissions",
      category: "Conversation",
      description: "Review what Grove may access",
      projections: {
        slash: { aliases: ["permissions"], order: 21 },
        palette: {},
      },
      handler: () => {
        actions().openPermissions();
      },
    },
    {
      id: "stop-all",
      title: "Stop this Agent and its helpers",
      category: "Conversation",
      description:
        "Stop this Agent and every Agent it started, and pause their schedules",
      projections: {
        slash: {
          aliases: ["stop"],
          order: 22,
          arguments: {
            hint: "all",
            words: [{ word: "all", arguments: { scope: "all" } }],
          },
        },
        palette: {},
      },
      availability: () =>
        actions().stopAll === undefined
          ? {
              status: "unavailable",
              reason:
                "Open a conversation with an Agent this App may stop to stop it.",
            }
          : { status: "available" },
      handler: () => {
        actions().stopAll?.();
      },
    },
    {
      id: "set-draft",
      title: "Set draft",
      category: "Conversation",
      description:
        "Fill the open writable Grove conversation's draft without sending it; text the person typed stays above it",
      projections: { agent: {} },
      action: {
        inputSchema: draftInputSchema,
        presentation: { type: "action" },
      },
      handler: ({ arguments: input }) => {
        const { text } = Schema.decodeUnknownSync(draftSchema, {
          onExcessProperty: "error",
        })(input);
        return { accepted: actions().setDraft(text) };
      },
    },
  ];
}

/**
 * The composer's command runtime: Grove's own catalog. Parakeet adds its
 * built-ins and the open Session's extension commands to the same runtime, so
 * the chat box shows only Grove's and that Session's commands.
 */
export function useGroveCommands(
  actions: GroveCommandActions,
  host: AppRoot["commands"] | undefined,
): WhistleRuntime {
  const latest = useRef(actions);
  latest.current = actions;
  const canCreateAgent = actions.createAgent !== undefined;
  const canCreateSession = actions.createSession !== undefined;
  const catalog = useMemo(() => groveCommands(() => latest.current), []);
  const runtime = useMemo(() => createWhistle(), []);
  useEffect(() => {
    const lease = runtime.contribute({
      sourceId: "grove",
      namespace: "grove",
      commands: catalog,
    });
    return () => {
      lease.dispose();
    };
  }, [catalog, runtime]);
  useEffect(
    () => (host ? registerCatalog(host, catalog) : undefined),
    [catalog, host, canCreateAgent, canCreateSession],
  );
  return runtime;
}
