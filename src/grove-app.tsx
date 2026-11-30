import { useAppContext } from "@fungi.computer/agar/react";
import { lazy, Suspense, useEffect, useState } from "react";
import type { ChatGillProps } from "./chat-gill.js";
import { FloatingChatContext } from "./floating-chat.js";
import { HeadLoading } from "./head-loading.js";
import { InboxApp } from "./inbox.js";

// The tile's composer and greeting are only for a surface tile; the full
// window never loads them.
const ChatGillApp = lazy(async () => {
  const module = await import("./chat-gill.js");
  return { default: module.ChatGillApp };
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
  return (gill ?? requested) === "chat" ? (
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
    <InboxApp
      connection={props.connection}
      {...(props.services === undefined ? {} : { services: props.services })}
    />
  );
}
