import { CHAT_STATUS_ITEM_IDS, type AppStatusItem } from "@fungi.computer/agar";
import { createContext, useContext } from "react";

/**
 * Whether the host floats this chat above its windows. The host then draws the
 * Agent's one avatar in its own button and the header actions in its own
 * header, so the widget draws neither.
 */
export const FloatingChatContext = createContext(false);

export function useFloatingChat(): boolean {
  return useContext(FloatingChatContext);
}

/**
 * What the widget tells a floating host through the status items every App
 * reports, one plain value per item. The ids are agar's `CHAT_STATUS_ITEM_IDS`,
 * the one list the host (Tourtois, `desktop/chat-status.ts`) reads too; each
 * side tests its half against agar's status schema. The Agent's name and avatar
 * reach the host from its own directory, by the id the widget names.
 */
export const chatStatusIds = CHAT_STATUS_ITEM_IDS;

export const newConversationOption = "new-conversation";

export type FloatingStatus = Readonly<{
  /** The Agent this chat is for, even while no conversation is open. */
  agentId: string | undefined;
  activity: "idle" | "thinking" | "speaking";
  /** The open conversation settled a turn, a reply or a failure, nobody has seen. */
  unread: boolean;
  canOpenGrove: boolean;
  canStart: boolean;
}>;

/** The items a floating host reads. */
export function floatingStatusItems(
  status: FloatingStatus,
): readonly AppStatusItem[] {
  return [
    ...(status.agentId === undefined
      ? []
      : [
          {
            id: chatStatusIds.agent,
            kind: "text" as const,
            text: status.agentId,
          },
        ]),
    { id: chatStatusIds.activity, kind: "text", text: status.activity },
    {
      id: chatStatusIds.unread,
      kind: "text",
      text: status.unread ? "yes" : "no",
    },
    {
      id: chatStatusIds.openInGrove,
      kind: "button",
      text: "Open in Grove",
      disabled: !status.canOpenGrove,
    },
    {
      id: chatStatusIds.options,
      kind: "menu",
      text: "Conversation options",
      options: [
        {
          id: newConversationOption,
          text: "New conversation",
          disabled: !status.canStart,
        },
      ],
    },
  ];
}
