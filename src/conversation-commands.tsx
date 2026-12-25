import { showConversationToast } from "./conversation-toast.js";
import type { ModelPreference } from "@fungi.computer/session-wire/model-preference";
import { useEffect, useState } from "react";
import type { AppRoot } from "@fungi.computer/agar";
import type { Session } from "@fungi.computer/session-wire";
import type { AgentModelList } from "@fungi.computer/shiitake/model-list";
import {
  sessionModelCommandDefinitions,
  sessionCommandDefinitions,
  type ParakeetCommandRuntime,
} from "@fungi.computer/parakeet/headless";
import { billingAction, usageNotice } from "./admission-link.js";
import { readAgentModels } from "./agent-models.js";

/** Registers commands only for an open conversation, after its client is needed. */
export function ConversationCommands({
  connection,
  agentId,
  session,
  commands,
  onForked,
  readModels,
  billing = false,
  onEffectiveModel,
  onModels,
}: {
  connection: AppRoot | null;
  agentId: string;
  session: Session;
  commands: ParakeetCommandRuntime;
  onForked: (sessionId: string) => void;
  readModels: boolean;
  /** Whether this host has a Billing page for the Team's credit. */
  billing?: boolean;
  onEffectiveModel: (model: ModelPreference | null | undefined) => void;
  /** The models this Agent may use, once the host has listed them. */
  onModels?: ((models: AgentModelList) => void) | undefined;
}) {
  const [revision, setRevision] = useState(0);
  const [modelCatalog, setModelCatalog] = useState<
    | { kind: "loading" }
    | { kind: "unavailable"; message: string }
    | { kind: "ready"; models: AgentModelList }
  >({ kind: "loading" });
  useEffect(() => {
    if (!connection || !readModels) return;
    const controller = new AbortController();
    setModelCatalog({ kind: "loading" });
    onEffectiveModel(undefined);
    void readAgentModels(
      connection.capabilities,
      agentId,
      controller.signal,
    ).then(
      (models) => {
        if (controller.signal.aborted) return;
        setModelCatalog({ kind: "ready", models });
        onModels?.(models);
      },
      (cause: unknown) => {
        if (!controller.signal.aborted)
          setModelCatalog({
            kind: "unavailable",
            message:
              cause instanceof Error
                ? cause.message
                : "This Agent's model catalog is unavailable",
          });
      },
    );
    // Opening reads saved metadata; it must not acquire an inference model.
    void session.modelPreference.read().then(
      (preference) => {
        // No saved override leaves the recorded timeline model authoritative.
        if (!controller.signal.aborted)
          onEffectiveModel(preference ?? undefined);
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        onEffectiveModel(undefined);
        showConversationToast(connection.ui, {
          variant: "error",
          message:
            cause instanceof Error
              ? cause.message
              : "The Agent's selected model could not be read. Open the model picker to try again.",
        });
      },
    );
    return () => {
      controller.abort();
    };
  }, [
    connection,
    agentId,
    session,
    readModels,
    revision,
    onEffectiveModel,
    onModels,
  ]);
  useEffect(() => {
    // One source owns the Session namespace. The model key, Settings and
    // /model all invoke the same command and Shiitake preference owner.
    const lease = commands.contribute({
      sourceId: "grove-session",
      namespace: "session",
      commands: [
        ...sessionCommandDefinitions(session, {
          sourceId: "grove-session",
          namespace: "session",
          sessionResumeAvailable: false,
          forkAvailable: true,
          onForked,
          showUsage:
            connection && billing
              ? ([title = "", ...rest]) => {
                  void connection.ui
                    .notify({
                      tone: "info",
                      title,
                      cause: [
                        ...rest,
                        "Your Team's credit is in Billing.",
                      ].join(" "),
                      key: usageNotice,
                      actions: [billingAction],
                    })
                    .catch((cause: unknown) => {
                      console.error("Chat usage notice failed", cause);
                    });
                }
              : undefined,
        }),
        ...(readModels
          ? sessionModelCommandDefinitions(session, {
              sourceId: "grove-session",
              namespace: "session",
              effectiveModel: () =>
                session.modelPreference.read({ effective: true }),
              models: modelCatalog.kind === "ready" ? modelCatalog.models : [],
              onModelChanged: () => {
                setRevision((value) => value + 1);
              },
              refreshModels: (signal) => {
                if (!connection)
                  return Promise.reject(
                    new Error("Agent connection is unavailable"),
                  );
                return readAgentModels(
                  connection.capabilities,
                  agentId,
                  signal,
                );
              },
              availability: () =>
                modelCatalog.kind === "ready" && modelCatalog.models.length > 0
                  ? { status: "available" }
                  : {
                      status: "unavailable",
                      reason:
                        modelCatalog.kind === "loading"
                          ? "Loading this Agent's models"
                          : modelCatalog.kind === "ready"
                            ? "No model provider is connected. Connect one in Model keys in Settings, then try again."
                            : modelCatalog.message,
                    },
            })
          : []),
      ],
    });
    return () => {
      lease.dispose();
    };
  }, [
    commands,
    session,
    onForked,
    modelCatalog,
    readModels,
    billing,
    connection,
    agentId,
  ]);
  return null;
}
