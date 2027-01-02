import { failureNotice } from "@fungi.computer/agar/notices";
import type { AppRoot } from "@fungi.computer/agar";

/** Billing intent leaves the App through its host, which owns the current Team. */
export const billingAction = { id: "billing", label: "Open Billing" };
/** What a chat used so far, with {@link billingAction} beside it. */
export const usageNotice = "grove-chat-usage";

/** Open the host's billing; the desktop says so when it cannot. */
export function openBilling(
  ui: Pick<AppRoot["ui"], "openTeamBilling" | "notify">,
  onOpened?: () => void,
): void {
  void ui
    .openTeamBilling()
    .then(
      () => {
        onOpened?.();
      },
      (cause: unknown) => {
        console.error("Chat Billing navigation failed", cause);
        return ui.notify(
          failureNotice("Billing could not be opened", cause, {
            reach: "desktop",
          }),
        );
      },
    )
    .catch((cause: unknown) => {
      console.error("Chat Billing notice failed", cause);
    });
}

/** A Billing link in the chat opens the host's billing, not a browser tab. */
export function openAdmissionLink(
  ui: AppRoot["ui"] | null,
  href: string,
): boolean {
  if (ui === null || !URL.canParse(href)) return false;
  const url = new URL(href);
  if (url.protocol !== "https:" || url.hash !== "#team-billing") return false;
  openBilling(ui);
  return true;
}
