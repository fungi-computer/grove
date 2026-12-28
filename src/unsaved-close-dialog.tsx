import { useRef } from "react";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";

/** Asked only when a window must close and its text could not be saved. */
export function UnsavedCloseDialog({
  answer,
}: {
  answer: (close: boolean) => void;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
    >
      <DialogContent initialFocus={keep}>
        <DialogHeader>
          <DialogTitle>Your message isn’t saved</DialogTitle>
          <DialogDescription>
            This window needs to close, and what you wrote here would be lost.
            Keep it open to copy your message first.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => {
              answer(true);
            }}
          >
            Close without saving
          </Button>
          <Button
            ref={keep}
            variant="primary"
            onClick={() => {
              answer(false);
            }}
          >
            Keep open
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
