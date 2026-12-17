import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { useShowAfter } from "@fungi.computer/caps/lib/show-after";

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
 * The conversation pane while it is not yet known what it will hold: Caps'
 * one muted loading line, in the column and place the empty state or the
 * conversation takes over, so nothing jumps. It is in the page from the first
 * frame but stays invisible for 150ms, so a quick open never flashes it.
 */
export function PaneLoading() {
  const shown = useShowAfter(true);
  return (
    <div
      className="m-auto flex transition-opacity duration-150 motion-reduce:transition-none"
      style={{ opacity: shown ? 1 : 0 }}
      data-pane-loading
      aria-busy="true"
    >
      <LoadingState framed={false} message="Opening conversation…" />
    </div>
  );
}
