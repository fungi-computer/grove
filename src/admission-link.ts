import { failureMessage } from "@fungi.computer/agar/errors";
import type { AppRoot } from "@fungi.computer/agar";

/** Billing intent leaves the App through its host, which owns the current Team. */
export function openBilling(
  ui: Pick<AppRoot["ui"], "openTeamBilling" | "showToast">,
): void {
  void ui.openTeamBilling().catch((cause: unknown) => {
    console.error("Chat Billing navigation failed", cause);
    return ui.showToast({
      message: failureMessage("Billing could not be opened", cause),
      tone: "error",
    });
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
