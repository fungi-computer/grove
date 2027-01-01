import { useSyncExternalStore } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { AppRoot } from "@fungi.computer/agar";
import {
  channelsRead,
  type AppWebsiteConversation,
} from "@fungi.computer/agar/channels";
import { capabilityQuery, queryKeys } from "@fungi.computer/agar/query";

export type WebsiteInboxRow = Readonly<{
  bindingId: string;
  agentId: string;
  siteLabel: string;
  conversation: AppWebsiteConversation;
}>;

/**
 * The website conversations the person may read, newest first, and whether the
 * lists are still loading. Only the reads: the setup chat needs these to leave
 * website-owned Sessions out of "the latest conversation", and must not pay for
 * the reply session, the opening owner or the held-reply actions that the
 * inbox adds on top (website-inbox.tsx).
 */
export function useWebsiteConversations(app: AppRoot | null) {
  useSyncExternalStore(
    (notify) => app?.capabilities.subscribe(notify) ?? (() => undefined),
    () => app?.capabilities.version ?? 0,
  );
  const canRead = app?.capabilities.has(channelsRead) === true;
  const directory = useQuery({
    ...capabilityQuery(
      app,
      channelsRead,
      queryKeys.of(app, "websites"),
      (owner) => owner.list(),
    ),
    enabled: canRead,
  });
  const websites = canRead ? (directory.data?.websites ?? []) : [];
  const pages = useQueries({
    queries: websites.map((site) => ({
      ...capabilityQuery(
        app,
        channelsRead,
        queryKeys.of(app, "website-conversations", site.bindingId),
        (owner) => owner.conversations({ bindingId: site.bindingId }),
      ),
      enabled: canRead,
    })),
  });
  const rows: WebsiteInboxRow[] = websites
    .flatMap((site, index) =>
      (pages[index]?.data?.conversations ?? []).map((conversation) => ({
        bindingId: site.bindingId,
        agentId: site.agentId,
        siteLabel: site.origins
          .map((origin) => new URL(origin).host)
          .join(", "),
        conversation,
      })),
    )
    .sort(
      (left, right) =>
        right.conversation.lastEventAt - left.conversation.lastEventAt,
    );
  return {
    canRead,
    rows,
    // Availability belongs to this binding's read, not another website's
    // pending/failed page. A successful directory omission is also definitive.
    hasReadMetadata: (bindingId: string): boolean => {
      const index = websites.findIndex((site) => site.bindingId === bindingId);
      return index < 0 ? directory.isSuccess : pages[index].isSuccess;
    },
    loading:
      canRead && (directory.isPending || pages.some((page) => page.isPending)),
    failed:
      canRead && (directory.isError || pages.some((page) => page.isError)),
  };
}
