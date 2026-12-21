import { useState } from "react";
import type {
  AppBackHandler,
  AppForwardHandler,
  AppNavigationActivationHandler,
  AppNavigationState,
  HostNavigation,
} from "@fungi.computer/agar";
import { WindowHeader } from "@fungi.computer/caps/components/window";

/** The proof host presents the same navigation data as Tourtois's Caps header. */
export function useWorkbenchWindowChrome() {
  const [state, setState] = useState<AppNavigationState>({
    canGoBack: false,
    canGoForward: false,
  });
  const [channel] = useState(() => {
    let back: AppBackHandler | undefined;
    let forward: AppForwardHandler | undefined;
    let activate: AppNavigationActivationHandler | undefined;
    const navigation: HostNavigation = {
      publish: (next) => {
        setState(next);
        return Promise.resolve();
      },
      onBack: (next) => {
        back = next;
        return () => {
          if (back === next) back = undefined;
        };
      },
      onForward: (next) => {
        forward = next;
        return () => {
          if (forward === next) forward = undefined;
        };
      },
      onActivate: (next) => {
        activate = next;
        return () => {
          if (activate === next) activate = undefined;
        };
      },
    };
    return {
      navigation,
      back: () => back?.(),
      forward: () => forward?.(),
      activate: (viewId: string) => activate?.({ kind: "view", viewId }),
    };
  });
  return {
    navigation: channel.navigation,
    header: (
      <WindowHeader
        title="Grove"
        views={state.views ?? []}
        view={state.view ?? "inbox"}
        onView={(id) => {
          void channel.activate(id);
        }}
        back={{
          label: "Back in Grove",
          disabled: !state.canGoBack,
          onBack: () => {
            void channel.back();
          },
        }}
        forward={{
          label: "Forward in Grove",
          disabled: !state.canGoForward,
          onForward: () => {
            void channel.forward();
          },
        }}
        popover={document.body}
      />
    ),
  };
}
