import type { Story, StoryDefault } from "@ladle/react";
import { ReadmeFrame } from "../../../packages/caps/workbench/readme-frame.js";
import { SimpleTimeline } from "./grove.stories.js";
export default { title: "Grove" } satisfies StoryDefault;
export const ReadmeConversation: Story = () => (
  <ReadmeFrame>
    <SimpleTimeline fullBleed />
  </ReadmeFrame>
);
ReadmeConversation.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 1280,
  readme: {
    height: 800,
    ready: "[data-agent-head=ready]",
    files: [
      "apps/grove/docs/media/conversation.png",
      "packages/oyster/docs/media/grove-conversation.png",
    ],
  },
};
export const ReadmePhone: Story = () => (
  <ReadmeFrame>
    <SimpleTimeline fullBleed />
  </ReadmeFrame>
);
ReadmePhone.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 390,
  readme: {
    height: 844,
    ready: "textarea",
    files: ["apps/grove/docs/media/readme-inbox-390.png"],
  },
};
