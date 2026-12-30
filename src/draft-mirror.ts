import { z } from "zod";
import { AppError } from "@fungi.computer/agar";
import {
  AppStorageError,
  type AppStorage,
  type AppStorageWatch,
  type ResolvedAppStorage,
} from "@fungi.computer/agar/storage";
import type {
  ParakeetDraftIdentity,
  UnsentPrompt,
} from "@fungi.computer/parakeet/headless";

const unsentSchema = z.object({
  requestId: z.string().min(1),
  text: z.string(),
  delivery: z.enum(["steer", "followUp"]),
  images: z.number().int().nonnegative(),
});
const recordSchema = z.object({
  entries: z.array(
    z.object({
      agentId: z.string(),
      sessionId: z.string(),
      text: z.string(),
      // Messages sent here that no Agent confirmed; absent when there are none.
      unsent: z.array(unsentSchema).optional(),
    }),
  ),
});
type Entry = z.infer<typeof recordSchema>["entries"][number];
const keyOf = (owner: ParakeetDraftIdentity) =>
  JSON.stringify([owner.agentId, owner.sessionId]);
const textIn = (entries: Entry[], owner: ParakeetDraftIdentity) =>
  entries.find((entry) => keyOf(entry) === keyOf(owner))?.text ?? "";
const unsentKey = (entry: Entry | undefined) =>
  JSON.stringify((entry?.unsent ?? []).map(({ requestId }) => requestId));
export type DraftSaveStatus =
  "loading" | "restored" | "saving" | "saved" | "not-saved";

/** One frame's acknowledged composer text, separate from Parakeet's journal. */
export class DraftMirror {
  ready = false;
  hydrated = false;
  private entries: z.infer<typeof recordSchema>["entries"] = [];
  private watch: AppStorageWatch | undefined;
  private closed = false;
  private unwatch: (() => void) | undefined;
  private observed: ResolvedAppStorage | undefined;
  private revision: number | null = null;
  private desired = new Map<string, Entry>();
  private current = new Map<string, Entry>();
  private mounted = new Map<string, number>();
  private conflicts = new Set<string>();
  private edited = new Set<string>();
  private saving = false;
  private retrying = false;
  private retryPending = false;
  /** A save lost the race: settle it once the save has finished. */
  private conflictToSettle = false;
  /** Automatic settles since the last good save, so a stubborn conflict cannot loop. */
  private autoSettles = 0;
  private failure = false;
  /** Another writer moved the record on: what was acknowledged may be gone. */
  private stale = false;
  private limited: AppStorageError | null = null;
  private behind = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextWrite = 0;
  /** A send emptied the box or changed what is unconfirmed: save without a pause. */
  private urgent = false;
  private urgentSaveDue = false;
  private version = 0;
  private listeners = new Set<() => void>();
  private held = new Set<() => boolean>();

  getVersion = () => this.version;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish() {
    this.version++;
    this.listeners.forEach((listener) => {
      listener();
    });
  }

  constructor(
    private storage: AppStorage | null,
    private failed: (cause: unknown) => void,
  ) {}

  private readSuperseded() {
    return this.closed || this.retryPending;
  }

  private setError(cause: unknown) {
    if (this.closed) return;
    this.failure = true;
    this.limited =
      cause instanceof AppStorageError &&
      (cause.code === "too_large" || cause.code === "quota_exceeded")
        ? cause
        : null;
    // Behind stays behind: a later 503 from the same move changes nothing.
    this.behind ||=
      cause instanceof AppStorageError &&
      cause.cause instanceof AppError &&
      cause.cause.code === "SELECTION_CHANGED";
    this.failed(cause);
    this.publish();
  }

  private stopWatching() {
    this.unwatch?.();
    this.unwatch = undefined;
    this.watch?.close();
    this.watch = undefined;
    this.observed = undefined;
  }

  /** A grant refresh changes the port, not this connection's draft writer. */
  replaceStorage(storage: AppStorage | null) {
    if (this.closed) return;
    this.storage = storage;
    this.stopWatching();
    this.retryPending = true;
    void this.retry();
  }

  private async armWatch() {
    const storage = this.storage;
    if (storage === null) throw new AppStorageError("unavailable");
    this.stopWatching();
    let watch: AppStorageWatch;
    try {
      watch = await storage.watch("chat-drafts");
    } catch (cause) {
      if (this.readSuperseded()) return undefined;
      throw cause;
    }
    if (this.readSuperseded()) {
      watch.close();
      return undefined;
    }
    this.watch = watch;
    const unsubscribe = watch.subscribe((snapshot) => {
      this.observed = snapshot;
      this.checkForeign();
    });
    // A watch that failed on its own is this mirror's failure, reported once
    // with its cause; a watch this mirror closed never reaches it.
    const unfail = watch.onFailure((cause) => {
      if (this.watch === watch) this.setError(cause);
    });
    this.unwatch = () => {
      unsubscribe();
      unfail();
    };
    return watch.get();
  }

  async start() {
    await this.retry();
  }

  text(owner: ParakeetDraftIdentity, fallback = "") {
    return (
      this.current.get(keyOf(owner))?.text ??
      (this.hydrated ? textIn(this.entries, owner) : fallback)
    );
  }

  /**
   * Whether storage acknowledged exactly this text for the conversation, with
   * nothing newer waiting. A later failed save or watch does not take it back.
   */
  stored(owner: ParakeetDraftIdentity, text: string) {
    return this.settled(owner) && textIn(this.entries, owner) === text;
  }

  /** The same, for a message sent here that no Agent had confirmed. */
  storedUnsent(owner: ParakeetDraftIdentity, text: string) {
    const key = keyOf(owner);
    return (
      this.settled(owner) &&
      (this.entries
        .find((entry) => keyOf(entry) === key)
        ?.unsent?.some((prompt) => prompt.text === text) ??
        false)
    );
  }

  private settled(owner: ParakeetDraftIdentity) {
    const key = keyOf(owner);
    return (
      this.hydrated &&
      !this.stale &&
      !this.desired.has(key) &&
      !this.conflicts.has(key)
    );
  }

  /** Messages this conversation sent that no Agent had confirmed. */
  unsent(owner: ParakeetDraftIdentity): readonly UnsentPrompt[] {
    const key = keyOf(owner);
    const entry =
      this.current.get(key) ??
      this.entries.find((candidate) => keyOf(candidate) === key);
    return entry?.unsent ?? [];
  }

  attach(owner: ParakeetDraftIdentity) {
    const key = keyOf(owner);
    this.mounted.set(key, (this.mounted.get(key) ?? 0) + 1);
    return () => {
      const remaining = (this.mounted.get(key) ?? 1) - 1;
      if (remaining > 0) this.mounted.set(key, remaining);
      else this.mounted.delete(key);
      this.discardSettled(key);
    };
  }

  private discardSettled(key: string) {
    if (this.mounted.has(key) || this.desired.has(key)) return;
    this.current.delete(key);
    this.edited.delete(key);
  }

  status(owner: ParakeetDraftIdentity): DraftSaveStatus {
    if (!this.ready) return "loading";
    if (this.awaitingUpdate()) return "saving";
    if (this.failure || this.conflicts.size > 0) return "not-saved";
    if (this.desired.has(keyOf(owner))) return "saving";
    return !this.edited.has(keyOf(owner)) && this.text(owner)
      ? "restored"
      : "saved";
  }

  stage(
    owner: ParakeetDraftIdentity,
    text: string,
    unsent: readonly UnsentPrompt[] = [],
  ) {
    if (this.closed || !this.ready) return;
    const entry: Entry = { ...owner, text };
    if (unsent.length > 0) entry.unsent = [...unsent];
    const previous = this.text(owner);
    const unsentChanged =
      unsentKey(entry) !==
      unsentKey({ ...entry, unsent: [...this.unsent(owner)] });
    this.current.set(keyOf(owner), entry);
    if (text === previous && !unsentChanged) return;
    // The window may close right after a send. What is saved then must not put
    // a sent message back in the box, nor lose one that is still on its way.
    if (unsentChanged || text === "") this.urgent = true;
    this.desired.set(keyOf(owner), entry);
    this.edited.add(keyOf(owner));
    this.publish();
    this.schedule();
  }

  async retry() {
    if (this.closed) return;
    if (this.saving || this.retrying) {
      this.retryPending = true;
      return;
    }
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.retryPending = false;
    this.conflictToSettle = false;
    this.retrying = true;
    try {
      const snapshot = await this.armWatch();
      if (snapshot === undefined || this.readSuperseded()) return;
      this.acceptSnapshot(snapshot);
    } catch (cause) {
      if (!this.readSuperseded()) this.setError(cause);
    } finally {
      this.retrying = false;
      if (!this.readSuperseded()) this.ready = true;
      this.resume();
    }
  }

  /** Reconcile a fresh owner snapshot without overwriting newer local edits. */
  private acceptSnapshot(snapshot: ResolvedAppStorage) {
    const member = snapshot.member;
    const entries =
      member === null ? [] : recordSchema.parse(member.value).entries;
    const conflicts = new Set<string>();
    for (const [key, entry] of this.current) {
      if (
        (this.conflicts.has(key) ||
          textIn(entries, entry) !== textIn(this.entries, entry)) &&
        entry.text !== textIn(entries, entry)
      ) {
        conflicts.add(key);
        this.desired.set(key, entry);
      }
    }
    this.conflicts = conflicts;
    this.entries = entries;
    this.hydrated = true;
    this.revision = member?.revision ?? null;
    this.failure = false;
    this.stale = false;
  }

  /**
   * Why the last save met a storage limit, in the host's words when it gave
   * any, or null when it was a passing fault or saved.
   */
  storageLimit() {
    if (!this.failure || this.limited === null) return null;
    return (
      this.limited.rejection.message ?? "This App's storage limit is reached."
    );
  }

  /** Whether any message has a conflict to settle. */
  hasConflicts() {
    return this.conflicts.size > 0;
  }

  /**
   * Whether the last save was turned away because this page is behind its Team.
   * The host replaces the page and says so; the text is saved on the way.
   */
  awaitingUpdate() {
    return this.failure && this.behind;
  }

  /** Whether the last save failed. */
  saveFailed() {
    return this.failure;
  }

  conflicted(owner: ParakeetDraftIdentity) {
    return this.conflicts.has(keyOf(owner));
  }

  choose(owner: ParakeetDraftIdentity, choice: "local" | "saved") {
    const key = keyOf(owner);
    if (!this.conflicts.delete(key)) return;
    if (choice === "saved") {
      this.current.set(key, {
        ...this.current.get(key),
        ...owner,
        text: textIn(this.entries, owner),
      });
      this.desired.delete(key);
    }
    this.publish();
    this.schedule();
  }

  private canSave() {
    return !(
      this.closed ||
      this.failure ||
      this.conflicts.size > 0 ||
      this.saving ||
      this.retrying ||
      this.retryPending ||
      this.desired.size === 0
    );
  }

  /** Typing is saved at most once a second; a send is saved in the same task. */
  private schedule() {
    if (!this.canSave()) return;
    if (this.urgent) {
      if (this.urgentSaveDue) return;
      this.urgentSaveDue = true;
      queueMicrotask(() => {
        this.urgentSaveDue = false;
        if (this.canSave()) void this.save();
      });
      return;
    }
    if (this.timer !== undefined) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        void this.save();
      },
      Math.max(0, this.nextWrite - Date.now()),
    );
  }

  private checkForeign() {
    if (
      this.closed ||
      this.saving ||
      this.retrying ||
      this.observed === undefined
    )
      return;
    const revision = this.observed.member?.revision ?? null;
    this.observed = undefined;
    if (
      revision === this.revision ||
      (revision !== null && this.revision !== null && revision < this.revision)
    )
      return;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.stale = true;
    if (!this.failure) {
      this.conflictToSettle = true;
      this.setError(new AppStorageError("conflict"));
      this.settleConflict();
    }
  }

  private async save() {
    if (this.storage === null || this.retrying || this.readSuperseded()) return;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.urgent = false;
    this.saving = true;
    this.nextWrite = Date.now() + 1000;
    const staged = new Map(this.desired);
    const entries = [
      ...this.entries.filter((entry) => !staged.has(keyOf(entry))),
      ...staged.values(),
    ].filter((entry) => entry.text !== "" || (entry.unsent?.length ?? 0) > 0);
    try {
      const ack = await this.storage.write({
        key: "chat-drafts",
        scope: "member",
        basedOn: this.revision,
        value: { entries },
      });
      if (this.closed) return;
      this.acknowledge(staged, entries, ack.revision);
    } catch (cause) {
      this.conflictToSettle =
        cause instanceof AppStorageError && cause.code === "conflict";
      this.setError(cause);
    } finally {
      this.saving = false;
      this.resume();
    }
  }

  /** Clear only the text this write acknowledged, keeping a newer edit or send. */
  private acknowledge(
    staged: ReadonlyMap<string, Entry>,
    entries: Entry[],
    revision: number,
  ) {
    this.entries = entries;
    this.revision = revision;
    for (const [key, entry] of staged) {
      const wanted = this.desired.get(key);
      if (
        wanted?.text === entry.text &&
        unsentKey(wanted) === unsentKey(entry)
      ) {
        this.desired.delete(key);
        this.discardSettled(key);
      }
    }
    this.autoSettles = 0;
    this.behind = false;
    this.stale = false;
  }

  /** Finish one read/write before refreshing its port or starting the next save. */
  private resume() {
    if (this.closed) return;
    if (this.retryPending) {
      void this.retry();
      return;
    }
    this.checkForeign();
    this.publish();
    this.schedule();
    this.settleConflict();
  }

  /** Find out what the other device wrote, once, if a conflict is waiting to be settled. */
  private settleConflict() {
    if (!this.conflictToSettle) return;
    this.conflictToSettle = false;
    if (this.hasConflicts() || this.autoSettles >= 3) return;
    this.autoSettles += 1;
    void this.retry();
  }

  /** Name what only this window has, such as an attached image. */
  hold(reader: () => boolean) {
    this.held.add(reader);
    return () => {
      this.held.delete(reader);
    };
  }

  /** Resolves once no read or write is on its way. */
  private async idle() {
    while (!this.closed && (this.saving || this.retrying))
      await new Promise<void>((resolve) => {
        const stop = this.subscribe(() => {
          stop();
          resolve();
        });
      });
  }

  /**
   * Save what is typed or still being sent now, also after a refused save, so
   * the window may close. False while something would be lost with it.
   */
  async settle(): Promise<boolean> {
    for (let turn = 0; turn < 4; turn++) {
      await this.idle();
      if (this.closed || this.desired.size === 0) break;
      if (this.failure || !this.hydrated) await this.retry();
      else if (this.hasConflicts()) break;
      else await this.save();
    }
    await this.idle();
    return this.canClose();
  }

  canClose(): boolean {
    return (
      this.closed ||
      (this.desired.size === 0 && ![...this.held].some((reader) => reader()))
    );
  }

  close() {
    this.closed = true;
    this.stopWatching();
    if (this.timer !== undefined) clearTimeout(this.timer);
  }
}
