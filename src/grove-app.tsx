import { useAppContext } from "@fungi.computer/agar/react";
import { Suspense, useEffect, useState } from "react";
import type { ChatGillProps } from "./chat-gill.js";
import { FloatingChatContext } from "./floating-chat.js";
import { HeadLoading } from "./head-loading.js";
import { lazyGroveModule, ModuleLoadBoundary } from "./lost-module.js";

// The full window's Agents, Conversations and dialogs are only for a window
// (a chat widget never loads them), and the widget's composer and greeting are
// only for a surface tile (the full window never loads them).
const InboxApp = lazyGroveModule(async () => {
  const module = await import("./inbox.js");
  return module.InboxApp;
});

const ChatGillApp = lazyGroveModule(async () => {
  const module = await import("./chat-gill.js");
  return module.ChatGillApp;
});

/**
 * Which Grove this frame is. The host tells a surface tile its Gill through
 * the open params; any other frame is the full Grove window.
 */
export function GroveApp(props: ChatGillProps): React.JSX.Element {
  const context = useAppContext(props.connection);
  const request = context?.openRequest ?? null;
  const requested =
    request?.kind === "navigate"
      ? request.params.find((param) => param.key === "gill")?.value
      : undefined;
  const requestedFloating =
    request?.kind === "navigate" &&
    request.params.some(
      (param) => param.key === "presentation" && param.value === "floating",
    );
  const requestedCollapsed =
    request?.kind === "navigate" &&
    request.params.some(
      (param) => param.key === "visibility" && param.value === "hidden",
    );
  // The request is only present on the launch; the frame keeps its kind.
  const [gill, setGill] = useState<string | null>(null);
  const [floating, setFloating] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    if (requested !== undefined) {
      setGill(requested);
      setFloating(requestedFloating);
      setCollapsed(requestedCollapsed);
    }
  }, [requested, requestedFloating, requestedCollapsed]);
  const chat = (gill ?? requested) === "chat";
  return (
    <ModuleLoadBoundary>
      {chat ? (
        // The same state the tile draws first, so loading it never leaves a blank frame.
        <Suspense
          fallback={
            <FloatingChatContext.Provider value={floating || requestedFloating}>
              <HeadLoading message="Getting ready…" />
            </FloatingChatContext.Provider>
          }
        >
          <ChatGillApp
            {...props}
            floating={floating || requestedFloating}
            collapsed={collapsed || requestedCollapsed}
          />
        </Suspense>
      ) : (
        <Suspense fallback={<HeadLoading message="Getting ready…" />}>
          <InboxApp
            connection={props.connection}
            {...(props.services === undefined
              ? {}
              : { services: props.services })}
          />
        </Suspense>
      )}
    </ModuleLoadBoundary>
  );
}
