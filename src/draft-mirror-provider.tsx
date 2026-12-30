import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { AppRoot } from "@fungi.computer/agar";
import { appStorage } from "@fungi.computer/agar/storage";
import { withDeadline } from "./deadline.js";
import { DraftMirror } from "./draft-mirror.js";
import { lazyGroveModule, ModuleLoadBoundary } from "./lost-module.js";

const UnsavedCloseDialog = lazyGroveModule(async () => {
  const { UnsavedCloseDialog } = await import("./unsaved-close-dialog.js");
  return UnsavedCloseDialog;
});

/** Longer than a save takes; past it the person decides. */
const closeSaveMs = 10_000;
/** While the person is asked, the save is tried again; the last delay repeats. */
const closeRetryDelaysMs = [2_000, 4_000, 8_000, 15_000] as const;

const Context = createContext<DraftMirror | null | undefined>(undefined);

/** The App connection owns one mirror across all of its conversation panes. */
export function DraftMirrorProvider({
  connection,
  children,
}: {
  connection: AppRoot | null;
  children: ReactNode;
}) {
  const subscribeCapabilities = useCallback(
    (listener: () => void) =>
      connection?.capabilities.subscribe(listener) ?? subscribeNone(),
    [connection],
  );
  const version = useSyncExternalStore(
    subscribeCapabilities,
    () => connection?.capabilities.version ?? 0,
  );
  const [owner, setOwner] = useState<{
    connection: AppRoot;
    initialVersion: number;
    mirror: DraftMirror;
  }>();
  useEffect(() => {
    if (connection === null) return;
    const mirror: DraftMirror = new DraftMirror(
      connection.capabilities.has(appStorage)
        ? connection.capabilities.require(appStorage)
        : null,
      // Failures show as the conversation's save toast; the mirror itself
      // settles a conflicting save once that save has finished.
      () => undefined,
    );
    setOwner({
      connection,
      initialVersion: connection.capabilities.version,
      mirror,
    });
    void mirror.start();
    return () => {
      mirror.close();
    };
  }, [connection]);
  const closing = useWindowClose(
    connection,
    owner?.connection === connection ? owner.mirror : null,
  );
  useEffect(() => {
    if (
      connection === null ||
      owner?.connection !== connection ||
      owner.initialVersion === version
    )
      return;
    owner.mirror.replaceStorage(
      connection.capabilities.has(appStorage)
        ? connection.capabilities.require(appStorage)
        : null,
    );
  }, [connection, owner, version]);
  return (
    <Context.Provider
      value={
        connection === null
          ? undefined
          : owner?.connection === connection
            ? owner.mirror
            : null
      }
    >
      {children}
      {closing === null ? null : (
        <ModuleLoadBoundary>
          <Suspense fallback={null}>
            <UnsavedCloseDialog answer={closing} />
          </Suspense>
        </ModuleLoadBoundary>
      )}
    </Context.Provider>
  );
}

/**
 * The host asks before it closes or replaces this window. What is typed or
 * still being sent is saved first; when that fails the person decides, so an
 * update never takes text away.
 */
function useWindowClose(
  connection: AppRoot | null,
  mirror: DraftMirror | null,
) {
  const [answer, setAnswer] = useState<((close: boolean) => void) | null>(null);
  useEffect(() => {
    if (connection === null || mirror === null) return;
    let asked: Promise<boolean> | undefined;
    let settleAsked: ((close: boolean) => void) | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const save = () =>
      withDeadline(mirror.settle(), closeSaveMs, "Saving your message").catch(
        (cause: unknown) => {
          console.error("Grove could not save before closing", cause);
          return false;
        },
      );
    const ask = async () => {
      if (await save()) return true;
      return new Promise<boolean>((resolve) => {
        const answered = (close: boolean) => {
          clearTimeout(retry);
          settleAsked = undefined;
          setAnswer(null);
          resolve(close);
        };
        // Once storage answers again there is nothing left to ask.
        const again = (tries: number) => {
          retry = setTimeout(
            () => {
              void save().then((saved) => {
                if (settleAsked !== answered) return;
                if (saved) answered(true);
                else again(tries + 1);
              });
            },
            closeRetryDelaysMs[Math.min(tries, closeRetryDelaysMs.length - 1)],
          );
        };
        settleAsked = answered;
        setAnswer(() => answered);
        again(0);
      });
    };
    const stop = connection.window.onBeforeClose((mode) => {
      if (mode === "automatic") return !asked && save();
      asked ??= ask().finally(() => {
        asked = undefined;
      });
      return asked;
    });
    return () => {
      stop();
      settleAsked?.(false);
    };
  }, [connection, mirror]);
  return answer;
}

const subscribeNone = () => () => undefined;
const versionNone = () => 0;
export function useDraftMirror() {
  const mirror = useContext(Context);
  useSyncExternalStore(
    mirror?.subscribe ?? subscribeNone,
    mirror?.getVersion ?? versionNone,
  );
  return mirror;
}
