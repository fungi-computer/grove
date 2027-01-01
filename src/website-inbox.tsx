import type { ConversationCodeUnavailable } from "@fungi.computer/parakeet/conversation-view";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AppRoot } from "@fungi.computer/agar";
import { useAppContext } from "@fungi.computer/agar/react";
import {
  channelsPersonalManage,
  type AppWebsiteConversation,
} from "@fungi.computer/agar/channels";
import { queryKeys } from "@fungi.computer/agar/query";
import {
  createConversationOpeningOwner,
  type OpenConversation,
  type Services,
} from "@fungi.computer/parakeet/conversation-opening";
import { createWebsiteReplySession } from "./website-reply-session.js";
import {
  useWebsiteConversations,
  type WebsiteInboxRow,
} from "./website-conversations.js";

export function useWebsiteInbox(
  app: AppRoot | null,
  services: Services,
  onError: (message: string | ConversationCodeUnavailable | null) => void,
) {
  const client = useQueryClient();
  const [selection, setSelection] = useState<Readonly<{
    bindingId: string;
    sessionId: string;
  }> | null>(null);
  const [open, setOpen] = useState<OpenConversation | null>(null);
  const { canRead, rows, loading, failed, hasReadMetadata } =
    useWebsiteConversations(app);
  const canManage = app?.capabilities.has(channelsPersonalManage) === true;
  const found = rows.find(
    (row) =>
      row.bindingId === selection?.bindingId &&
      row.conversation.sessionId === selection.sessionId,
  );
  // A selected conversation does not disappear while its Computer-scoped
  // directory reloads. Keep only the selected view's last authorized metadata;
  // a successful new read or a revoked grant is authoritative immediately.
  const lastSelected = useRef<WebsiteInboxRow>();
  const metadataUnavailable =
    selection !== null && !hasReadMetadata(selection.bindingId);
  if (found !== undefined || !canRead || !metadataUnavailable)
    lastSelected.current = found;
  const retained = lastSelected.current;
  const selected =
    found ??
    (metadataUnavailable &&
    retained?.bindingId === selection.bindingId &&
    retained.conversation.sessionId === selection.sessionId
      ? retained
      : undefined);
  const computerId = useAppContext(app)?.computerId ?? null;
  const boundComputer = useRef(computerId);
  const opening = useMemo(
    () =>
      app === null
        ? null
        : createConversationOpeningOwner({
            connection: app,
            queryClient: client,
            services,
            onPending: () => undefined,
            onConversation: setOpen,
            onError,
            reportsSelection: false,
          }),
    [app, client, services, onError],
  );
  useEffect(
    () => () => {
      opening?.close();
    },
    [opening],
  );
  useEffect(() => {
    if (!canRead) opening?.clear();
  }, [canRead, opening]);
  useLayoutEffect(() => {
    if (boundComputer.current === computerId) return;
    boundComputer.current = computerId;
    if (canRead) opening?.rebind();
  }, [canRead, computerId, opening]);
  const action = useMutation({
    mutationFn: (
      intent: {
        bindingId: string;
        sessionId: string;
      } & (
        | { kind: "release"; expectedVersion: number; confirm: boolean }
        | { kind: "hold"; expectedVersion: number; confirm: boolean }
      ),
    ) => {
      if (app === null) throw new Error("No App connection");
      const owner = app.capabilities.require(channelsPersonalManage);
      return intent.kind === "hold"
        ? owner.hold({
            bindingId: intent.bindingId,
            sessionId: intent.sessionId,
            expectedVersion: intent.expectedVersion,
            confirm: intent.confirm,
          })
        : owner.release({
            bindingId: intent.bindingId,
            sessionId: intent.sessionId,
            expectedVersion: intent.expectedVersion,
            confirm: intent.confirm,
          });
    },
    onSuccess: (conversation, intent) => {
      client.setQueryData<{ conversations: AppWebsiteConversation[] }>(
        queryKeys.of(app, "website-conversations", intent.bindingId),
        (previous) =>
          previous === undefined
            ? undefined
            : {
                conversations: previous.conversations.map((item) =>
                  item.sessionId === conversation.sessionId
                    ? conversation
                    : item,
                ),
              },
      );
    },
  });
  const selectedBindingId = selected?.bindingId;
  const selectedSessionId = selected?.conversation.sessionId;
  const heldByYou = selected?.conversation.heldByYou === true;
  const session = useMemo(
    () =>
      open === null ||
      selectedBindingId === undefined ||
      selectedSessionId === undefined ||
      app === null
        ? null
        : createWebsiteReplySession(open.session, {
            bindingId: selectedBindingId,
            sessionId: selectedSessionId,
            canReply: () =>
              heldByYou && app.capabilities.has(channelsPersonalManage),
            reply: (input) =>
              app.capabilities.require(channelsPersonalManage).reply(input),
          }),
    [app, open, selectedBindingId, selectedSessionId, heldByYou],
  );
  const clear = useCallback(() => {
    opening?.clear();
    setSelection(null);
    lastSelected.current = undefined;
    setOpen(null);
    action.reset();
  }, [opening, action.reset]);
  return {
    canRead,
    canManage,
    rows,
    selected,
    session,
    action,
    loading,
    failed,
    clear,
    select: (row: WebsiteInboxRow) => {
      if (!canRead) return;
      if (
        selected?.bindingId === row.bindingId &&
        selected.conversation.sessionId === row.conversation.sessionId &&
        open !== null
      )
        return;
      setSelection({
        bindingId: row.bindingId,
        sessionId: row.conversation.sessionId,
      });
      setOpen(null);
      action.reset();
      opening?.select(row.agentId, row.conversation.sessionId);
    },
  };
}
