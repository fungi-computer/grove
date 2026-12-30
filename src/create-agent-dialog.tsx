import type { AppWindow } from "@fungi.computer/agar";
import { useCallback, useRef, type RefObject } from "react";
import type {
  AppAgentComputerChoice,
  AppAgentCreateInput,
} from "@fungi.computer/agar/agents";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@fungi.computer/caps/components/dialog";
import { CreateAgentForm } from "./create-agent-form.js";

export function CreateAgentDialog({
  open,
  appWindow,
  pending,
  error,
  addCredit,
  computers,
  create,
  onClose,
  returnFocus,
}: {
  open: boolean;
  appWindow?: Pick<AppWindow, "onRecoverUnsavedText"> | undefined;
  pending: boolean;
  error: string | null;
  addCredit: (() => Promise<void>) | null;
  /**
   * The Team's Computers for the picker: loading, offered (newest first),
   * not offered by this host, or unreadable.
   */
  computers:
    | { status: "loading" }
    | { status: "offered"; computers: readonly AppAgentComputerChoice[] }
    | { status: "not-offered" }
    | { status: "unavailable"; message: string };
  create: (intent: AppAgentCreateInput) => Promise<boolean>;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement>;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement | null>(null);
  // The dialog places focus once, as it opens. Behind the Computers load the
  // name field arrives later, and takes focus only while the dialog itself
  // still holds it: a person who has moved on keeps their place.
  const attachName = useCallback((field: HTMLInputElement | null) => {
    input.current = field;
    if (field?.ownerDocument.activeElement === popup.current) field.focus();
  }, []);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogContent
        ref={popup}
        className="flex flex-col gap-lg"
        initialFocus={input}
        finalFocus={returnFocus}
        keepMounted={false}
      >
        <DialogHeader>
          <DialogTitle>New Agent</DialogTitle>
          <DialogDescription>
            Agents chat, write and work with you.
          </DialogDescription>
        </DialogHeader>
        {computers.status === "loading" ? (
          <p role="status">Loading your Computers…</p>
        ) : (
          <CreateAgentForm
            appWindow={appWindow}
            create={create}
            computers={
              computers.status === "offered"
                ? computers.computers
                : computers.status === "unavailable"
                  ? []
                  : null
            }
            computersUnavailable={
              computers.status === "unavailable" ? computers.message : null
            }
            inputRef={attachName}
            error={error}
            addCredit={addCredit}
            onCancel={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
