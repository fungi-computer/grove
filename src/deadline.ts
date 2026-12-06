/**
 * How long Grove waits on each step of starting a conversation before it stops
 * waiting and says so. A step that never answers (a host RPC that hangs, a
 * Session creation that never returns) must not leave the Start button
 * disabled for good: the start settles, the failure names its cause, and a retry
 * reuses the same request ID, so a creation that did finish is replayed.
 */
export type StartDeadlines = Readonly<{
  /** The member's first-session claim, after which a fresh request ID is used. */
  claimMs: number;
  /** Creating the Session through the Agent. */
  sessionMs: number;
  /** The Team's setup prompt claim, after which the prompt is not sent. */
  setupClaimMs: number;
}>;

export const defaultStartDeadlines: StartDeadlines = {
  claimMs: 10_000,
  sessionMs: 30_000,
  setupClaimMs: 15_000,
};

/** Rejects with a plain cause when `work` has not settled within `ms`. */
export function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  what: string,
): Promise<T> {
  const seconds = Math.max(1, Math.round(ms / 1000));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          `${what} did not answer within ${String(seconds)} ${seconds === 1 ? "second" : "seconds"}`,
        ),
      );
    }, ms);
  });
  return Promise.race([work, limit]).finally(() => {
    clearTimeout(timer);
  });
}
