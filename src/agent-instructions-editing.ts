import type { AppAgentInstructions } from "@fungi.computer/agar";
import { useCallback, useState } from "react";

/**
 * One Agent's Instructions being edited. It outlives the button and dialog:
 * when the page's grants are published again, the Agent list and the file are
 * cleared and read anew, and both can be gone for a while.
 */
export type InstructionsEditing = Readonly<{
  /** Counts each opening of the editor and each change of Agent. */
  round: number;
  opened: boolean;
  /** The owner's own text; null while they have typed nothing. */
  draft: string | null;
  /** The file they typed over: the base every save is checked against. */
  over: AppAgentInstructions | null;
  /** A save was refused because the file changed since `over`. */
  stale: boolean;
}>;

const closed = {
  opened: false,
  draft: null,
  over: null,
  stale: false,
};

type Held = Readonly<{ agentId: string | null; editing: InstructionsEditing }>;

/** The edit of `agentId`; another Agent's starts closed, no Agent keeps it. */
export function useInstructionsEditing(agentId: string | null) {
  const [held, setHeld] = useState<Held>({
    agentId,
    editing: { ...closed, round: 0 },
  });
  if (agentId !== null && held.agentId !== agentId)
    setHeld({ agentId, editing: { ...closed, round: held.editing.round + 1 } });
  const owner = held.agentId;
  const { round } = held.editing;
  const open = useCallback(() => {
    setHeld((current) =>
      current.agentId === owner
        ? {
            agentId: owner,
            editing: {
              ...closed,
              opened: true,
              round: current.editing.round + 1,
            },
          }
        : current,
    );
  }, [owner]);
  // Belongs to this Agent and round: a save or reload that ends later, with
  // another Agent or a newer edit on screen, changes nothing.
  const change = useCallback(
    (next: Partial<Omit<InstructionsEditing, "round">>) => {
      setHeld((current) =>
        current.agentId === owner && current.editing.round === round
          ? { agentId: owner, editing: { ...current.editing, ...next } }
          : current,
      );
    },
    [owner, round],
  );
  return { editing: held.editing, open, change };
}
