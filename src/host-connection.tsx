import { Alert } from "@fungi.computer/caps/components/alert";
import { Button } from "@fungi.computer/caps/components/button";
import { OpenFromTeam } from "@fungi.computer/caps/blocks/open-from-team";
import { Sigil } from "@fungi.computer/sigils";
import type { AppError } from "@fungi.computer/agar/errors";
import type { AppMountState } from "@fungi.computer/agar-browser/react";
import { createElement } from "react";
import { GroveApp } from "./grove-app.js";

/**
 * What Grove's page draws for each state of its host connection. The host's
 * launch request chooses the window or chat, so the window is not rendered
 * before it arrives (it would download its whole UI into every chat frame).
 * The host owns the opening indicator until then. A failure shows its cause
 * and Retry (the mount's generic line is turned off for it). Outside a Team,
 * at a public address, there is nothing to load.
 */
export function renderHost(
  state: AppMountState,
  retry: () => void,
): React.ReactNode {
  if (state.status === "connecting") return null;
  if (state.status === "not-hosted")
    return createElement(HostFailure, { error: state.error, onRetry: retry });
  if (state.status === "standalone")
    return (
      <OpenFromTeam
        icon={<Sigil name="chat" />}
        title="Grove can't show conversations here"
      />
    );
  return createElement(GroveApp, { connection: state.app });
}

/**
 * A host that could not be reached, with the cause in plain words and the
 * person's own Retry. Retry reloads the page, which starts the handshake again.
 */
function HostFailure({
  error,
  onRetry,
}: {
  error: AppError;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <div className="flex min-h-dvh flex-col justify-center p-3">
      <Alert
        className="mx-auto w-full max-w-[28rem]"
        tone="error"
        title="Grove couldn't connect to your Team."
        description={`${error.message}.`}
        action={
          <Button variant="ghost" size="sm" onClick={onRetry}>
            Retry
          </Button>
        }
      />
    </div>
  );
}
