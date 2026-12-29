import type { AppStorage } from "@fungi.computer/agar/storage";
import * as Schema from "effect/Schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { withDeadline } from "./deadline.js";

/** The member's own storage key for the chat they last opened. */
const savedChatKey = "last-chat";

const savedChatSchema = Schema.Struct({
  agentId: Schema.String,
  sessionId: Schema.String,
});
type SavedChat = typeof savedChatSchema.Type;

const decodeSavedChat = Schema.decodeUnknownOption(savedChatSchema);

async function write(storage: AppStorage, chat: SavedChat | null) {
  const stored = await storage.read(savedChatKey);
  await storage.write({
    key: savedChatKey,
    scope: "member",
    basedOn: stored.member?.revision ?? null,
    value: chat,
  });
}

/**
 * The chat the person last opened themselves, so a reload comes back to it.
 * `saved` is undefined while it is being read.
 */
export function useSavedChat(
  storage: AppStorage | undefined,
  connected: boolean,
  deadlineMs: number,
) {
  const [saved, setSaved] = useState<SavedChat | null>();
  const writes = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!connected) return;
    let left = false;
    // What the person opens meanwhile is newer than what was stored.
    const settle = (chat: SavedChat | null) => {
      if (!left)
        setSaved((current) => (current === undefined ? chat : current));
    };
    if (!storage) {
      settle(null);
      return;
    }
    void withDeadline(
      storage.read(savedChatKey),
      deadlineMs,
      "Reading the last chat",
    ).then(
      (stored) => {
        const chat = decodeSavedChat(stored.member?.value);
        settle(chat._tag === "Some" ? chat.value : null);
      },
      (cause: unknown) => {
        console.warn("The last opened chat could not be read", cause);
        settle(null);
      },
    );
    return () => {
      left = true;
    };
  }, [storage, connected, deadlineMs]);
  const remember = useCallback(
    (chat: SavedChat | null) => {
      setSaved(chat);
      if (!storage) return;
      writes.current = writes.current.then(() =>
        write(storage, chat).catch((cause: unknown) => {
          console.warn("The last opened chat could not be saved", cause);
        }),
      );
    },
    [storage],
  );
  return [saved, remember] as const;
}
