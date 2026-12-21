import { createContext } from "react";
import type { AppView } from "@fungi.computer/agar";

export type GroveView = "inbox" | "approvals";

/** Grove owns the views; the lazy Inbox navigation publishes them to its host. */
export const GroveViews = createContext<{
  items: readonly AppView[];
  value: GroveView;
  select: (id: string) => void;
} | null>(null);
