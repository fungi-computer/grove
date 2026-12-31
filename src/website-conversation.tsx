import { useCallback, useEffect, useState } from "react";
import { messageDisplayAuthor } from "@fungi.computer/agar/agents";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@fungi.computer/caps/components/dialog";
import { Parakeet } from "@fungi.computer/parakeet";
import type { ParakeetToast } from "@fungi.computer/parakeet/headless";
import type { AppRoot } from "@fungi.computer/agar";
import { showConversationToast } from "./conversation-toast.js";
import type { useWebsiteInbox } from "./website-inbox.js";

export function WebsiteConversation({
  inbox,
  ui,
}: {
  inbox: ReturnType<typeof useWebsiteInbox>;
  ui: AppRoot["ui"] | null;
}) {
  const { selected, session, action, canManage } = inbox;
  const [confirmation, setConfirmation] = useState<Readonly<{
    bindingId: string;
    sessionId: string;
    version: number;
    name: string;
  }> | null>(null);
  useEffect(() => {
    setConfirmation(null);
  }, [selected?.bindingId, selected?.conversation.sessionId, canManage]);
  const actionError = action.error;
  useEffect(() => {
    if (actionError === null) return;
    showConversationToast(ui, {
      variant: "error",
      message:
        "This conversation changed or website access was removed. Refresh and try again.",
    });
  }, [actionError, ui]);
  const onToast = useCallback(
    (toast: ParakeetToast) => {
      showConversationToast(ui, toast);
    },
    [ui],
  );
  if (selected === undefined) return null;
  const conversation = selected.conversation;
  return (
    <section
      className="flex min-h-0 flex-1 flex-col"
      aria-label="Website conversation"
    >
      <div className="flex min-h-8 items-center gap-2 border-b border-base-300 px-2">
        <span className="min-w-0 flex-1 text-sm">
          {conversation.closed
            ? "Closed. Answer in the newer conversation with this name."
            : conversation.heldByYou
              ? "You're replying. The Agent is paused."
              : conversation.held
                ? `${conversation.heldByName ?? "A teammate"} is replying.`
                : "The Agent is replying. Take over to answer as yourself."}
        </span>
        {canManage && !conversation.closed ? (
          <Button
            size="xs"
            disabled={action.isPending}
            onClick={() => {
              const target = {
                bindingId: selected.bindingId,
                sessionId: conversation.sessionId,
              };
              if (conversation.heldByYou)
                action.mutate({
                  kind: "release",
                  ...target,
                  expectedVersion: conversation.holdVersion,
                  confirm: false,
                });
              else if (conversation.held)
                setConfirmation({
                  ...target,
                  version: conversation.holdVersion,
                  name: conversation.heldByName ?? "A teammate",
                });
              else
                action.mutate({
                  kind: "hold",
                  ...target,
                  expectedVersion: conversation.holdVersion,
                  confirm: false,
                });
            }}
          >
            {conversation.heldByYou ? "Hand back to Agent" : "Take over"}
          </Button>
        ) : null}
      </div>
      <Dialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirmation?.name} is replying — take over?
            </DialogTitle>
            <DialogDescription>
              You will reply as yourself. Their replies stop until they take
              over again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              disabled={action.isPending || !canManage}
              onClick={() => {
                if (confirmation === null) return;
                action.mutate({
                  kind: "hold",
                  bindingId: confirmation.bindingId,
                  sessionId: confirmation.sessionId,
                  expectedVersion: confirmation.version,
                  confirm: true,
                });
                setConfirmation(null);
              }}
            >
              Take over
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {!canManage ? (
        <p className="p-3 text-sm">
          Allow takeover in Grove's App permissions to reply. Your Team
          permissions still apply.
        </p>
      ) : null}
      {session ? (
        <div className="min-h-0 flex-1">
          <Parakeet
            authorOf={messageDisplayAuthor}
            disambiguateAuthors
            key={`${selected.bindingId}:${conversation.sessionId}`}
            session={session}
            onToast={onToast}
            markdownPolicy="visitor"
            composerActionVariant="outline"
            // A prompt here is the person's reply: Retry would send the
            // visitor their own question back.
            retryRuns={false}
          />
        </div>
      ) : null}
    </section>
  );
}
