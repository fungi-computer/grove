import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { AppRoot } from "@fungi.computer/agar";
import { appStorage } from "@fungi.computer/agar/storage";
import { DraftMirror } from "./draft-mirror.js";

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
