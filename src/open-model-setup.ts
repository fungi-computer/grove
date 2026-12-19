import type { AppRoot } from "@fungi.computer/agar";
import { failureNotice, messageNotice } from "@fungi.computer/agar/notices";

export const connectModelLabel = "Connect a model";

/** First run and an open conversation use the same host setup and toast. */
export async function openModelSetup(
  ui: Pick<AppRoot["ui"], "openSetup" | "notify">,
): Promise<void> {
  const options = { reach: "desktop" } as const;
  try {
    if ((await ui.openSetup("model")) === "opened") return;
  } catch (cause) {
    return ui.notify(
      failureNotice("Model keys could not open", cause, options),
    );
  }
  await ui.notify(
    messageNotice("Model keys are unavailable on this host.", "error", options),
  );
}
