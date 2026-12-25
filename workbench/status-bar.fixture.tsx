import type {
  AppRoot,
  AppStatusActionHandler,
  AppStatusItem,
} from "@fungi.computer/agar";
import {
  AppStatusBar,
  AppStatusControl,
} from "@fungi.computer/caps/blocks/app-status-bar";
import { useState, useSyncExternalStore } from "react";
import { NoticeToaster } from "@fungi.computer/caps/blocks/notice-toaster";
import {
  createNoticeCenter,
  type NoticeActivation,
} from "@fungi.computer/agar/notices";

/** The workbench host draws Grove's declared footer keys outside the App. */
export function useWorkbenchStatusBar() {
  const [items, setItems] = useState<readonly AppStatusItem[]>([]);
  const [channel] = useState(() => {
    let handler: AppStatusActionHandler | undefined;
    let noticeHandler: ((action: NoticeActivation) => void) | undefined;
    const center = createNoticeCenter();
    const source = center.source({ id: "grove", label: "Grove" }, (action) =>
      noticeHandler?.(action),
    );
    const status: Pick<
      AppRoot["ui"],
      | "reportStatus"
      | "onStatusAction"
      | "notify"
      | "clearNotice"
      | "onNoticeAction"
    > = {
      notify: (notice) => {
        source.report(notice);
        return Promise.resolve();
      },
      clearNotice: (key) => {
        source.clear(key);
        return Promise.resolve();
      },
      onNoticeAction: (next) => {
        noticeHandler = next;
        return () => {
          if (noticeHandler === next) noticeHandler = undefined;
        };
      },
      reportStatus: (next) => {
        setItems(next);
        return Promise.resolve();
      },
      onStatusAction: (next) => {
        handler = next;
        return () => {
          if (handler === next) handler = undefined;
        };
      },
    };
    return {
      status,
      center,
      act: (itemId: string, optionId?: string) =>
        handler?.(optionId === undefined ? { itemId } : { itemId, optionId }),
    };
  });
  const notices = useSyncExternalStore(
    channel.center.subscribe,
    channel.center.snapshot,
  );
  const bar =
    items.length === 0 ? (
      // The desktop's window holds this place while its App opens, too.
      <AppStatusBar aria-hidden />
    ) : (
      <AppStatusBar aria-label="Grove status">
        {items.map((item) => (
          <AppStatusControl
            key={item.id}
            item={item}
            container={null}
            onUse={(_key, optionId) => {
              void channel.act(item.id, optionId);
            }}
          />
        ))}
      </AppStatusBar>
    );
  return {
    status: channel.status,
    bar: (
      <>
        <NoticeToaster
          live={notices.live.map((notice) => ({
            ...notice,
            id: notice.entryId,
            durationMs: notice.lifetimeMs,
          }))}
          placement="app"
          onAction={(id, actionId) => {
            channel.center.act(id, actionId);
          }}
          onDismiss={channel.center.dismiss}
        />
        {bar}
      </>
    ),
  };
}
