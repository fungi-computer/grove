import type {
  AppAgent,
  AppAgentArchiveResult,
} from "@fungi.computer/agar/agents";
import { Button } from "@fungi.computer/caps/components/button";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { Ellipsis } from "lucide-react";
import { useRef, useState } from "react";

/** Why the host changed nothing, after "Gardener wasn't archived: ". */
export const archiveRefusals = {
  working:
    "it is still working or waiting for an answer. Stop it or let it finish first",
  waiting:
    "it is waiting for work it gave another Agent. Try again when that is done",
  not_allowed:
    "only the person who made it, or a Team owner or admin, can do that",
  gone: "it no longer exists",
  self: "an Agent can't archive itself. Ask the person who made it, or a Team owner or admin",
  unreadable:
    "we couldn't check whether it is working, so nothing changed. Try again in a moment",
  archived: "it is already archived. Open Archived Agents to restore it",
  app_not_approved:
    "Grove isn't allowed to archive Agents. A Team owner or admin can allow it in the App's permissions",
  signed_out: "you're signed out. Sign in again, then try once more",
  team_suspended:
    "this Team is suspended. Write to support to ask why and how to open it again",
} satisfies Record<
  Extract<AppAgentArchiveResult, { refused: string }>["refused"],
  string
>;

/** What the archived list knows: still reading, refused with a reason, or read. */
export type ArchivedAgentsRead =
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "failed"; reason: string; retry: () => void }>
  | Readonly<{ status: "read"; agents: readonly AppAgent[] }>;

/**
 * The menu of the selected Agent, a cell of the Agent rail. It archives that Agent when the host
 * lets this person, and opens the archived Agents, which every list leaves out.
 */
export function ArchiveAgentControl({
  agent,
  working,
  archive,
  archived,
  onOpenArchived,
  restore,
  failed,
}: {
  /** An archive or restore that threw instead of answering. */
  failed: (change: "archive" | "restore", name: string, cause: unknown) => void;
  /** The Agent the list is about; absent while it shows every Agent. */
  agent: AppAgent | undefined;
  /** One of its chats is running, so the host would refuse. */
  working: boolean;
  /** Resolves true once archived; the caller reports a refusal. */
  archive: (agent: AppAgent) => Promise<boolean>;
  archived: ArchivedAgentsRead;
  /** The archived list is read only while its dialog is open. */
  onOpenArchived: (open: boolean) => void;
  /** Resolves once the host has answered; the caller reports a refusal. */
  restore: (agent: AppAgent) => Promise<boolean>;
}) {
  // The dialog keeps its Agent: archiving takes it out of the list behind it.
  const [asking, setAsking] = useState<AppAgent | null>(null);
  const [listing, setListing] = useState(false);
  const list = (open: boolean) => {
    setListing(open);
    onOpenArchived(open);
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              aria-label={
                agent === undefined
                  ? "Agent actions"
                  : `Actions for ${agent.name}`
              }
              className="grove-rail-cell relative size-12 rounded-field p-0"
            >
              <span className="grove-rail-mark grid size-full place-items-center">
                <Ellipsis size={20} />
              </span>
            </Button>
          }
        />
        <DropdownMenuContent align="start">
          {agent?.mayArchive === true ? (
            <DropdownMenuItem
              onSelect={() => {
                setAsking(agent);
              }}
            >
              Archive Agent
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() => {
              list(true);
            }}
          >
            Archived Agents
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {asking === null ? null : (
        <ArchiveDialog
          name={asking.name}
          working={working && asking.agentId === agent?.agentId}
          archive={() =>
            archive(asking).catch((cause: unknown) => {
              failed("archive", asking.name, cause);
              return false;
            })
          }
          onClose={() => {
            setAsking(null);
          }}
        />
      )}
      {listing ? (
        <ArchivedDialog
          archived={archived}
          restore={(each) =>
            restore(each).catch((cause: unknown) => {
              failed("restore", each.name, cause);
              return false;
            })
          }
          onClose={() => {
            list(false);
          }}
        />
      ) : null}
    </>
  );
}

function ArchiveDialog({
  name,
  working,
  archive,
  onClose,
}: {
  name: string;
  working: boolean;
  archive: () => Promise<boolean>;
  onClose: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent forceBackdrop initialFocus={cancel}>
        <DialogHeader>
          <DialogTitle>Archive {name}?</DialogTitle>
          <DialogDescription>
            It starts no new work. Its schedules pause, and messages from your
            website or Discord get no answer. Its conversations, files and
            Computer stay, and you can restore it from Archived Agents.
          </DialogDescription>
        </DialogHeader>
        {working ? (
          <p role="status" className="m-0 text-sm font-medium">
            {name} is working right now. Stop it or let it finish first.
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose
            ref={cancel}
            disabled={busy}
            render={<Button variant="ghost" />}
          >
            Cancel
          </DialogClose>
          <Button
            variant="destructive"
            loading={busy}
            disabled={busy || working}
            onClick={() => {
              setBusy(true);
              void archive().then((done) => {
                if (done) onClose();
                else setBusy(false);
              });
            }}
          >
            Archive
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ArchivedDialog({
  archived,
  restore,
  onClose,
}: {
  archived: ArchivedAgentsRead;
  restore: (agent: AppAgent) => Promise<boolean>;
  onClose: () => void;
}) {
  const [restoring, setRestoring] = useState<string | null>(null);
  // The host names what this person may bring back; the rest is not theirs.
  const agents =
    archived.status === "read"
      ? archived.agents.filter((agent) => agent.mayArchive === true)
      : [];
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent forceBackdrop>
        <DialogHeader>
          <DialogTitle>Archived Agents</DialogTitle>
          <DialogDescription>
            They keep their conversations and files but start no new work.
            Restoring one also resumes the schedules that archiving paused.
          </DialogDescription>
        </DialogHeader>
        {archived.status === "loading" ? (
          <p role="status" className="m-0 text-sm">
            Loading archived Agents…
          </p>
        ) : archived.status === "failed" ? (
          <div className="flex items-center justify-between gap-2 text-sm">
            <p role="alert" className="m-0 min-w-0">
              {archived.reason}
            </p>
            <Button size="xs" variant="outline" onClick={archived.retry}>
              Try again
            </Button>
          </div>
        ) : agents.length === 0 ? (
          <p className="m-0 text-sm">There are no Agents you can restore.</p>
        ) : (
          <DataList
            density="compact"
            aria-label="Archived Agents"
            className="max-h-64 overflow-y-auto"
          >
            {agents.map((agent) => (
              <DataRow
                key={agent.agentId}
                className="flex h-8 items-center gap-2 py-0"
              >
                <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                <Button
                  size="xs"
                  variant="outline"
                  aria-label={`Restore ${agent.name}`}
                  loading={restoring === agent.agentId}
                  disabled={restoring !== null}
                  onClick={() => {
                    setRestoring(agent.agentId);
                    void restore(agent).then(() => {
                      setRestoring(null);
                    });
                  }}
                >
                  Restore
                </Button>
              </DataRow>
            ))}
          </DataList>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
