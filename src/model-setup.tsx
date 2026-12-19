import { useState } from "react";
import { KeyRound, PanelLeftOpen } from "lucide-react";
import type { AppRoot } from "@fungi.computer/agar";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { connectModelLabel, openModelSetup } from "./open-model-setup.js";

/** The first conversation's prerequisite, and the real way to meet it. */
export function ModelSetup({
  connection,
  navigation,
}: {
  connection: AppRoot;
  /** One-column Grove: the Agent list lives in a sheet, so the pane offers it. */
  navigation?: { open: boolean; onOpen: () => void };
}) {
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try {
      await openModelSetup(connection.ui);
    } catch (cause: unknown) {
      console.error("Grove model setup notice failed", cause);
    } finally {
      setOpening(false);
    }
  };
  return (
    <EmptyState
      className="inbox-empty"
      variant="list"
      title="No model connected"
      description="Agents need a model to reply. Connect Cloudflare Workers AI, or add a key from your own model provider."
      actionList={[
        {
          label: connectModelLabel,
          icon: <KeyRound />,
          pending: opening,
          onSelect: () => void open(),
        },
        ...(navigation
          ? [
              {
                label: "Agents and conversations",
                icon: <PanelLeftOpen />,
                onSelect: navigation.onOpen,
              },
            ]
          : []),
      ]}
    />
  );
}
