import { describeAppError } from "@fungi.computer/agar/errors";
import {
  failureNotice,
  messageNotice,
  type NoticeInput,
} from "@fungi.computer/agar/notices";
import type { AppAgentInstructions } from "@fungi.computer/agar";
import { Button } from "@fungi.computer/caps/components/button";
import { ConfirmAction } from "@fungi.computer/caps/components/confirm-action";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { Textarea } from "@fungi.computer/caps/components/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@fungi.computer/caps/components/tooltip";
import { NotebookPen } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { InstructionsEditing } from "./agent-instructions-editing.js";

/** How a save ended; the control words each for the owner. */
export type InstructionsSave =
  "saved" | "conflict" | "too_large" | Readonly<{ failed: unknown }>;

/** What an empty editor suggests; it is a placeholder, never saved text. */
function starterTemplate(name: string): string {
  return `# ${name}'s instructions\n\nWrite what ${name} should do in every conversation, in plain language.\n\n- Keep replies short.\n`;
}

const utf8 = new TextEncoder();
const number = (value: number) => value.toLocaleString("en-US");
/** The counter appears once a draft is this close to the limit. */
const counterFromShare = 0.8;

/** Why there is no file to edit yet, in the editor's place until there is one. */
function InstructionsWait({
  reason,
  failed,
  reading,
  retry,
}: {
  reason: string;
  failed: boolean;
  reading: boolean;
  retry: () => Promise<void>;
}) {
  return failed ? (
    <div className="flex h-8 items-center gap-sm text-sm">
      <span role="status" className="truncate" title={reason}>
        {reason}
      </span>
      <Button
        type="button"
        className="h-8 shrink-0"
        size="sm"
        variant="ghost"
        loading={reading}
        onClick={() => {
          void retry();
        }}
      >
        Try again
      </Button>
    </div>
  ) : (
    <p role="status" className="text-sm text-base-content/70">
      {reason}. The file opens here by itself.
    </p>
  );
}

/**
 * Owner-only editor for the AGENTS.md on the selected Agent's Home Computer.
 * The file is the only copy: the Agent reads it each run and can edit it too,
 * so a save made over a changed file is refused and the owner reloads instead
 * of overwriting it.
 */
export function AgentInstructionsControl({
  agentId,
  name,
  file,
  waiting,
  reading,
  failure,
  editing,
  open,
  change,
  save,
  reload,
  notify,
}: {
  agentId: string;
  name: string;
  /** The file as the host read it; absent until it has been read. */
  file: AppAgentInstructions | undefined;
  /** While there is no file: the Computer refused a read that is tried again. */
  waiting: boolean;
  /** A read is under way. */
  reading: boolean;
  /** Why the last read that ended gave no file, also while the next one runs. */
  failure: Error | null;
  /** The edit, held where a cleared file or Agent list does not end it. */
  editing: InstructionsEditing;
  /** Start a new edit on the file as it is. */
  open: () => void;
  /** Change this edit; ignored once another Agent or a newer edit is held. */
  change: (next: Partial<Omit<InstructionsEditing, "round">>) => void;
  save: (
    agentId: string,
    edit: { expectedContent: string | null; content: string },
  ) => Promise<InstructionsSave>;
  /** Read the file again; rejects when the host cannot be reached. */
  reload: () => Promise<AppAgentInstructions>;
  /** A transient message in the host's toast. */
  notify: (notice: NoticeInput) => void;
}) {
  const { opened, draft, over, stale } = editing;
  const [saving, setSaving] = useState(false);
  // The round whose reload is under way: it replaces the text, so none is typed.
  const [reloading, setReloading] = useState<number | null>(null);
  const fieldId = useId();
  // Typed text keeps its editor while the file itself is being read again.
  const edited = file ?? (draft === null ? null : over);
  const base = over?.content ?? null;
  const limit = edited?.limit ?? 0;
  // Until they type, the editor shows the file as last read.
  const shown = draft ?? edited?.content ?? "";
  const bytes = utf8.encode(shown).byteLength;
  const overLimit = edited !== null && bytes > limit;
  const showCounter = overLimit || bytes >= limit * counterFromShare;
  const unchanged = draft === null || draft === (base ?? "");
  const noHome = file?.home === null;
  const reason = noHome
    ? `Choose a Computer for ${name} first`
    : file !== undefined
      ? "Edit instructions"
      : failure !== null
        ? describeAppError(failure).message
        : waiting
          ? "Your Computer is starting"
          : "Reading the instructions";
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (!opened || failure === null || file !== undefined) {
      announced.current = null;
    } else if (announced.current !== reason) {
      announced.current = reason;
      notify(failureNotice("Couldn't load instructions", failure));
    }
  }, [opened, failure, file, reason, notify]);
  /** Drops the owner's text, so only their own Reload asks for it. */
  const reloadFile = async () => {
    setReloading(editing.round);
    try {
      await reload();
      change({ draft: null, over: null, stale: false });
    } catch (cause) {
      // The dialog stays as it is, with the owner's edits.
      console.error("Instructions reload failed", cause);
      notify(failureNotice("Couldn't reload this file", cause));
    }
    setReloading((current) => (current === editing.round ? null : current));
  };
  const readAgain = async () => {
    try {
      await reload();
    } catch (cause) {
      // The dialog itself says why.
      console.error("Instructions read failed", cause);
    }
  };
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <IconButton
              aria-label="Instructions"
              aria-haspopup={noHome ? undefined : "dialog"}
              className={noHome ? "opacity-40" : undefined}
              icon={<NotebookPen size={14} aria-hidden="true" />}
              disabled={noHome}
              onClick={() => {
                open();
              }}
            />
          </span>
        </TooltipTrigger>
        <TooltipContent>{reason}</TooltipContent>
      </Tooltip>
      <Dialog
        open={opened}
        onOpenChange={(next) => {
          if (!next && !saving) change({ opened: false });
        }}
      >
        <DialogContent
          className="flex flex-col gap-lg"
          keepMounted={false}
          forceBackdrop
        >
          <DialogHeader>
            <DialogTitle>{name}'s instructions</DialogTitle>
            <DialogDescription>
              {name} follows these at the start of every conversation, and can
              update them as it learns.
            </DialogDescription>
            {edited?.home ? (
              <p className="text-xs text-base-content/70">
                Saved as AGENTS.md on {edited.home.name}. Other Agents that use{" "}
                {edited.home.name} read it too.
              </p>
            ) : null}
          </DialogHeader>
          {file === undefined && (edited === null || failure !== null) ? (
            <InstructionsWait
              reason={reason}
              failed={failure !== null}
              reading={reading}
              retry={readAgain}
            />
          ) : null}
          {edited === null ? null : (
            <div className="grid gap-xs">
              <label htmlFor={fieldId} className="text-sm font-medium">
                Instructions
              </label>
              <Textarea
                id={fieldId}
                rows={14}
                className="font-mono text-sm"
                value={shown}
                invalid={overLimit}
                disabled={saving || reloading === editing.round}
                placeholder={starterTemplate(name)}
                onChange={(event) => {
                  change({
                    draft: event.currentTarget.value,
                    ...(draft === null && { over: edited }),
                  });
                }}
              />
              {showCounter ? (
                <p
                  className={`text-xs ${overLimit ? "text-error" : "text-base-content/70"}`}
                  role={overLimit ? "alert" : undefined}
                >
                  {bytes === shown.length ? "" : "About "}
                  {number(bytes)} of {number(limit)} characters
                  {overLimit ? ". Shorten it to save." : ""}
                </p>
              ) : null}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => {
                change({ opened: false });
              }}
            >
              {edited === null ? "Close" : "Cancel"}
            </Button>
            {edited === null ? null : stale ? (
              unchanged ? (
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => {
                    void reloadFile();
                  }}
                >
                  Reload
                </Button>
              ) : (
                <ConfirmAction
                  mode="hold"
                  variant="primary"
                  label="Hold to reload"
                  confirmLabel="Hold to reload and lose your edits"
                  onConfirm={reloadFile}
                />
              )
            ) : (
              <Button
                type="button"
                variant="primary"
                loading={saving}
                disabled={saving || overLimit || unchanged}
                onClick={() => {
                  if (draft === null) return;
                  setSaving(true);
                  void save(agentId, {
                    expectedContent: base,
                    content: draft,
                  }).then((result) => {
                    setSaving(false);
                    if (result === "saved") change({ opened: false });
                    else if (result === "conflict") {
                      change({ stale: true });
                      notify(
                        messageNotice(
                          `${name} changed this file. Reload to see it.`,
                          "warning",
                        ),
                      );
                    } else
                      notify(
                        result === "too_large"
                          ? messageNotice(
                              "That file is too large to save.",
                              "error",
                            )
                          : failureNotice(
                              "The instructions could not be saved",
                              result.failed,
                            ),
                      );
                  });
                }}
              >
                Save
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
