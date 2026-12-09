import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import { useShowAfter } from "@fungi.computer/caps/lib/show-after";
import { HeadLoading } from "./head-loading.js";
import type { AppAgent } from "@fungi.computer/agar/agents";

/**
 * Thirty-two pixel bars, one per row the list will draw. They keep their room
 * from the first frame and fade in only when the read is slow.
 */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  const shown = useShowAfter(true);
  return (
    <div
      aria-hidden="true"
      className="flex flex-col gap-0.5 px-2 py-1 transition-opacity duration-150 motion-reduce:transition-none"
      style={{ opacity: shown ? 1 : 0 }}
      data-rows-skeleton
    >
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="block h-8 w-full rounded-field" />
      ))}
    </div>
  );
}

/**
 * The conversation pane while it is not yet known what it will hold: nothing
 * for 150ms, then a skeleton of the thread and its composer, and one status
 * line only after a second. The same boxes carry the real conversation in.
 */
export function PaneLoading({
  message,
  agent,
}: {
  message: string;
  agent?: AppAgent | undefined;
}) {
  const shown = useShowAfter(true);
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-pane-loading
      aria-busy="true"
    >
      <div
        aria-hidden="true"
        className="flex flex-none flex-col gap-2 p-3 transition-opacity duration-150 motion-reduce:transition-none"
        style={{ opacity: shown ? 1 : 0 }}
      >
        <Skeleton className="block h-8 w-2/3 rounded-field" />
        <Skeleton className="block h-8 w-1/2 self-end rounded-field" />
        <Skeleton className="block h-8 w-3/5 rounded-field" />
      </div>
      <HeadLoading agent={agent} message={message} />
      <div
        aria-hidden="true"
        className="mx-2 mb-2 flex-none transition-opacity duration-150 motion-reduce:transition-none"
        style={{ opacity: shown ? 1 : 0 }}
      >
        <Skeleton className="block h-16 w-full rounded-box" />
      </div>
    </div>
  );
}
