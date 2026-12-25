import type { AppRoot } from "@fungi.computer/agar";
import { messageNotice, type NoticeInput } from "@fungi.computer/agar/notices";

/** A Conversation's transient message goes to the host's toast, not into the page. */
export function showConversationToast(
  ui: AppRoot["ui"] | null,
  toast: Readonly<{
    message: string;
    variant: Parameters<typeof messageNotice>[1];
  }>,
): void {
  showConversationNotice(
    ui,
    messageNotice(toast.message, toast.variant, { reach: "desktop" }),
  );
}

/** A notice that already keeps what happened and why apart. */
export function showConversationNotice(
  ui: AppRoot["ui"] | null,
  notice: NoticeInput,
): void {
  if (ui === null) return;
  void ui.notify(notice).catch((cause: unknown) => {
    console.error("Chat toast failed", cause);
  });
}
