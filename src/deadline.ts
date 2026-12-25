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
  /** A first message Grove expects by itself, after which the chat is shown as empty. */
  firstMessageMs: number;
  /** Saving an Agent's Instructions; longer than the host's own limit, which names the cause. */
  instructionsMs: number;
}>;

export const defaultStartDeadlines: StartDeadlines = {
  claimMs: 10_000,
  sessionMs: 30_000,
  setupClaimMs: 15_000,
  firstMessageMs: 15_000,
  instructionsMs: 45_000,
};

function unanswered(what: string, ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return new Error(
    `${what} did not answer within ${String(seconds)} ${seconds === 1 ? "second" : "seconds"}`,
  );
}

/**
 * Rejects when `work` has not settled within `ms`: with a plain cause naming
 * `what`, or with the error `late` makes.
 */
export function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  what: string,
  late: () => Error = () => unanswered(what, ms),
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(late());
    }, ms);
  });
  return Promise.race([work, limit]).finally(() => {
    clearTimeout(timer);
  });
}
