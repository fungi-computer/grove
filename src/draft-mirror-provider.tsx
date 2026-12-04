import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { AppRoot } from "@fungi.computer/agar";
import { appStorage, AppStorageError } from "@fungi.computer/agar/storage";
import { DraftMirror } from "./draft-mirror.js";
import { lazyGroveModule, ModuleLoadBoundary } from "./lost-module.js";

const Context = createContext<DraftMirror | null | undefined>(undefined);
const DraftConflictToast = lazyGroveModule(async () => {
  const module = await import("./draft-conflict-toast.js");
  return module.DraftConflictToast;
});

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
    version: number;
    mirror: DraftMirror;
  }>();
  const [conflict, setConflict] = useState<{ mirror: DraftMirror }>();
  useEffect(() => {
    if (connection === null) return;
    const mirror: DraftMirror = new DraftMirror(
      connection.capabilities.has(appStorage)
        ? connection.capabilities.require(appStorage)
        : null,
      (cause) => {
        if (cause instanceof AppStorageError && cause.code === "conflict") {
          setConflict({ mirror });
          return;
        }
        // Any other failure stays in the composer footer's save status; a
        // toast there would cover the Send key.
      },
    );
    setOwner({ connection, version, mirror });
    void mirror.start();
    return () => {
      mirror.close();
      setConflict(undefined);
    };
  }, [connection, version]);
  return (
    <Context.Provider
      value={
        connection === null
          ? undefined
          : owner?.connection === connection && owner.version === version
            ? owner.mirror
            : null
      }
    >
      {children}
      {conflict ? (
        <ModuleLoadBoundary>
          <Suspense fallback={null}>
            <DraftConflictToast conflict={conflict} />
          </Suspense>
        </ModuleLoadBoundary>
      ) : null}
    </Context.Provider>
  );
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
