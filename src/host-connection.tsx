import { Alert } from "@fungi.computer/caps/components/alert";
import { Button } from "@fungi.computer/caps/components/button";
import type { AppError } from "@fungi.computer/agar/errors";
import type { AppMountState } from "@fungi.computer/agar-browser/react";
import { createElement } from "react";
import { DraftMirrorProvider } from "./draft-mirror-provider.js";
import { GroveApp } from "./grove-app.js";
import { PaneLoading } from "./pane-loading.js";

/**
 * What Grove's page draws for each state of its host connection. The host's
 * launch request chooses the window or chat, so the window is not rendered
 * before it arrives (it would download its whole UI into every chat frame).
 * Until then the skeleton shows; a host that cannot be reached shows its cause
 * and Retry (the mount's generic line is turned off for it).
 */
export function renderHost(
  state: AppMountState,
  retry: () => void,
): React.ReactNode {
  if (state.status === "connecting") return createElement(HostConnecting);
  if (state.status === "not-hosted")
    return createElement(HostFailure, { error: state.error, onRetry: retry });
  return createElement(DraftMirrorProvider, {
    connection: state.app,
    children: createElement(GroveApp, { connection: state.app }),
  });
}

/**
 * What Grove draws before the host has connected: its own loading skeleton, in
 * the window's frame, never a blank page. The handshake has its own deadline
 * (see `connectApp`); past it the page shows {@link HostFailure}.
 */
function HostConnecting(): React.JSX.Element {
  return <PaneLoading message="Connecting to Oyster…" />;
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
        title="Grove couldn't connect to Oyster."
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
