import type { Story, StoryDefault } from "@ladle/react";
import { useEffect, useRef, useState } from "react";
import { mountApp } from "@fungi.computer/agar-browser/react";
import { createQueryClient } from "@fungi.computer/agar/query";
import { GroveApp } from "../src/grove-app.js";
import { createGroveFixture } from "./fixtures.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Grove window" } satisfies StoryDefault;

/**
 * The full window mounted through `GroveApp`, as the real page does, in a story
 * file that does not import the window itself: its Agents and Conversations
 * arrive as the lazy chunk they are in the build, so a proof can hold it back.
 */
function ThroughAppStory({ chat = false }: { chat?: boolean }) {
  const [fixture] = useState(() =>
    createGroveFixture(
      chat ? "starter" : "inbox",
      chat
        ? {
            kind: "navigate",
            requestId: "setup-lazy",
            params: [{ key: "gill", value: "chat" }],
          }
        : null,
      [],
      "ready",
    ),
  );
  const [services] = useState(() =>
    chat
      ? {
          ...fixture.services,
          createClient: async (
            options: Parameters<typeof fixture.services.createClient>[0],
          ) => {
            // Hold asynchronous client acquisition without sharing the real client
            // chunk with the workbench's eagerly imported Session fixtures.
            await fetch("/__grove-client-ready");
            return fixture.services.createClient(options);
          },
        }
      : fixture.services,
  );
  const [queryClient] = useState(createQueryClient);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) throw new Error("Grove window mount is missing");
    return mountApp(element, { name: "Grove", queryClient }, () => (
      <GroveApp
        {...fixture}
        services={services}
        connection={fixture.connection}
      />
    ));
  }, [fixture, queryClient, services]);
  return (
    <div
      className="mx-auto h-[calc(100dvh-2*var(--spacing-xl))] min-h-96 w-full max-w-[76rem]"
      style={{ contain: "layout" }}
      ref={root}
    />
  );
}

export const ThroughApp: Story = () => <ThroughAppStory />;
export const SetupThroughApp: Story = () => <ThroughAppStory chat />;
