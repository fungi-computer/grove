import { useLayoutEffect } from "react";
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
 *
 * `over` lays it over a pane that is already filling in below, at the same
 * place, so one line lasts until there is something to read.
 */
export function PaneLoading({ over = false }: { over?: boolean }) {
  const shown = useShowAfter(true);
  const line = (
    <div
      className="m-auto flex transition-opacity duration-150 motion-reduce:transition-none"
      style={{ opacity: shown ? 1 : 0 }}
      data-pane-loading
      aria-busy="true"
    >
      <LoadingState framed={false} message="Opening conversation…" />
    </div>
  );
  return over ? (
    <div className="pointer-events-none absolute inset-0 flex">{line}</div>
  ) : (
    line
  );
}

/** Stands where an empty thread would speak, and says while it is empty. */
export function EmptyThread({
  onEmpty,
}: {
  onEmpty: (empty: boolean) => void;
}) {
  useLayoutEffect(() => {
    onEmpty(true);
    return () => {
      onEmpty(false);
    };
  }, [onEmpty]);
  return null;
}
