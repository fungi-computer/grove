import { useEffect, useState } from "react";
import type { AppRoot } from "@fungi.computer/agar";
import type { Session } from "@fungi.computer/session-wire";
import type { AgentModelList } from "@fungi.computer/shiitake/model-list";
import {
  sessionModelCommandDefinitions,
  sessionCommandDefinitions,
  type ParakeetCommandRuntime,
} from "@fungi.computer/parakeet/headless";
import { readAgentModels } from "./agent-models.js";

/** Registers commands only for an open conversation, after its client is needed. */
export function ConversationCommands({
  connection,
  agentId,
  session,
  commands,
  onForked,
  readModels,
}: {
  connection: AppRoot | null;
  agentId: string;
  session: Session;
  commands: ParakeetCommandRuntime;
  onForked: (sessionId: string) => void;
  readModels: boolean;
}) {
  const [modelCatalog, setModelCatalog] = useState<
    | { kind: "loading" }
    | { kind: "unavailable" }
    | { kind: "ready"; models: AgentModelList }
  >({ kind: "loading" });
  useEffect(() => {
    if (!connection || !readModels) return;
    const controller = new AbortController();
    setModelCatalog({ kind: "loading" });
    void readAgentModels(
      connection.capabilities,
      agentId,
      controller.signal,
    ).then(
      (models) => {
        if (!controller.signal.aborted)
          setModelCatalog({ kind: "ready", models });
      },
      () => {
        if (!controller.signal.aborted)
          setModelCatalog({ kind: "unavailable" });
      },
    );
    return () => {
      controller.abort();
    };
  }, [connection, agentId, readModels]);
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
        }),
        ...(readModels
          ? sessionModelCommandDefinitions(session, {
              sourceId: "grove-session",
              namespace: "session",
              models: modelCatalog.kind === "ready" ? modelCatalog.models : [],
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
                            ? "This Agent has no available models"
                            : "This Agent's model catalog is unavailable",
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
    connection,
    agentId,
  ]);
  return null;
}
