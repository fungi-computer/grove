import type { AppRoot } from "@fungi.computer/agar";
import { failureNotice, messageNotice } from "@fungi.computer/agar/notices";

export const connectModelLabel = "Connect a model";

/** How long after its window closed a host may take to say a model is there. */
const HEARD_WITHIN_MS = 5_000;

export type ModelSetupHost = Readonly<{
  ui: Pick<AppRoot["ui"], "openSetup" | "notify">;
  context: AppRoot["context"];
}>;

/**
 * Open the host's window for connecting a model, over the chat. Settles once
 * it is closed: true when Agents have a model to run on now. First run and an
 * open conversation use the same window and toast.
 */
export async function openModelSetup({
  ui,
  context,
}: ModelSetupHost): Promise<boolean> {
  const options = { reach: "desktop" } as const;
  const ready = () => context.get().setup?.models === "ready";
  const before = ready();
  try {
    if ((await ui.openSetup("model")) === "opened")
      // One that was there before says nothing about this window.
      return !before && (await becomes(context, ready));
  } catch (cause) {
    await ui.notify(failureNotice("Model keys could not open", cause, options));
    return false;
  }
  await ui.notify(
    messageNotice("Model keys are unavailable on this host.", "error", options),
  );
  return false;
}

function becomes(
  context: AppRoot["context"],
  ready: () => boolean,
): Promise<boolean> {
  return new Promise((resolve) => {
    let stop: () => void = () => undefined;
    const settle = (answer: boolean) => {
      clearTimeout(timer);
      stop();
      resolve(answer);
    };
    const timer = setTimeout(() => {
      settle(false);
    }, HEARD_WITHIN_MS);
    stop = context.subscribe(() => {
      if (ready()) settle(true);
    });
    if (ready()) settle(true);
  });
}
