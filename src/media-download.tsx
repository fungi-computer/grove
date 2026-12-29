import type {
  AppBrowserAction,
  AppBrowserActionRefusal,
  AppRoot,
} from "@fungi.computer/agar";
import { APP_BROWSER_SAVE_MAX_BYTES, AppError } from "@fungi.computer/agar";
import {
  computerReadFile,
  readComputerFile,
} from "@fungi.computer/agar/computer";
import { failureMessage } from "@fungi.computer/agar/errors";
import { Button } from "@fungi.computer/caps/components/button";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { Download } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { showConversationToast } from "./conversation-toast.js";
import { showsSamePicture } from "./picture-match.js";

/** What a download needs from the mounted App. */
export type MediaDownloadHost = Pick<
  AppRoot,
  "ui" | "capabilities" | "context"
>;

/** A file the chat message itself references. */
export type ChatFile = Readonly<{
  path: string;
  /** Absent when the message does not say: then the file is never read. */
  computerId?: string | undefined;
  /** Present when Prints keeps it, so its "Open in Prints" reaches it. */
  printId?: string | undefined;
}>;

/** One picture or video a message shows. */
export type ChatMedia = Readonly<{
  kind: "picture" | "video";
  file?: ChatFile | undefined;
  /** The bytes the chat shows, which the host may have shrunk. */
  copy?: Readonly<{ data: string; mimeType: string }> | undefined;
  /** The copy is the whole original, unshrunk. */
  copyIsOriginal?: boolean | undefined;
  /** The copy shows the Computer's last saved copy, not its current file. */
  copyIsStale?: boolean | undefined;
}>;

/** Only a file that is what the message shows is ever read. */
const filePattern = {
  picture: /\.(?:png|jpe?g|gif|webp)$/iu,
  video: /\.mp4$/iu,
} satisfies Record<ChatMedia["kind"], RegExp>;

type Source =
  | Readonly<{ from: "file"; file: ChatFile }>
  | Readonly<{ from: "copy"; original: boolean; note?: string | undefined }>
  | Readonly<{ from: "nowhere"; why: string }>;

/**
 * Where the bytes come from: the original when the chat holds it or this App
 * can read it, else the chat's copy. `null` leaves a Print to "Open in Prints".
 */
function sourceOf(
  media: ChatMedia,
  computerId: string | null,
  canRead: boolean,
): Source | null {
  if (media.copy && media.copyIsOriginal)
    return {
      from: "copy",
      original: true,
      note: media.copyIsStale ? staleNote : undefined,
    };
  const file =
    media.file && filePattern[media.kind].test(media.file.path)
      ? media.file
      : undefined;
  // A file whose Computer is unknown is never guessed to be the selected one.
  const here = computerId !== null && file?.computerId === computerId;
  if (file && here && canRead) return { from: "file", file };
  if (file?.printId !== undefined) return null;
  if (media.copy)
    return {
      from: "copy",
      original: false,
      note: `Saved the chat copy; ${copyReason(file, computerId)}`,
    };
  return { from: "nowhere", why: nowhereReason(file, computerId) };
}

const staleNote =
  "Saved the Computer's last saved copy, not the current file: the Computer could not be asked.";

/** Why the chat's copy was saved in place of the original. */
function copyReason(
  file: ChatFile | undefined,
  computerId: string | null,
): string {
  if (!file) return "it may be smaller than the original.";
  if (file.computerId === undefined)
    return "the original is on a Computer this chat can't identify.";
  if (computerId === null) return "choose a Computer to download the original.";
  if (file.computerId !== computerId)
    return "the original is on a Computer Grove doesn't have open.";
  return "turn on Read files in Grove's permissions to download the original.";
}

function nowhereReason(
  file: ChatFile | undefined,
  computerId: string | null,
): string {
  if (computerId === null) return "Choose a Computer to download this.";
  if (file && file.computerId !== computerId)
    return "It is on a different Computer from the one Grove has open. Choose that Computer, then try again.";
  return "Grove isn't allowed to read files on this Computer. Turn on Read files in Grove's permissions.";
}

type SaveFile = Extract<AppBrowserAction, { kind: "saveFile" }>;

/** The file to save and what the person must know about it. */
type Prepared = Readonly<{ save: SaveFile; note: string | undefined }>;

const unverifiedNote =
  "Saved the copy from the chat: the Computer's file could not be matched to this picture.";

/** Today, as the person's own calendar has it. */
function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

/**
 * The bytes to save, with private picture details removed as Prints does. A
 * message with a chat copy is a script's word about a file, so that file is
 * saved only when it is the picture shown.
 */
async function prepare(
  media: ChatMedia,
  source: Exclude<Source, { from: "nowhere" }>,
  app: MediaDownloadHost,
  signal: AbortSignal,
): Promise<Prepared> {
  const { exportStoredMedia } =
    await import("@fungi.computer/darkroom/provenance");
  const copy =
    media.copy &&
    new Blob([Uint8Array.from(atob(media.copy.data), (c) => c.charCodeAt(0))], {
      type: media.copy.mimeType,
    });
  let note = source.from === "copy" ? source.note : undefined;
  let bytes: Blob | undefined;
  if (source.from === "file") {
    bytes = await readComputerFile(
      app.capabilities,
      { path: source.file.path },
      {
        signal,
        onSavedCopy: () => {
          note = staleNote;
        },
      },
    );
    if (copy && !(await showsSamePicture(bytes, copy))) {
      bytes = undefined;
      note = unverifiedNote;
    }
  }
  const original = bytes !== undefined || media.copyIsOriginal === true;
  bytes ??= copy;
  if (!bytes) throw new Error("The chat holds no copy of this picture");
  // Beside a chat copy the name is built here: no text from the message.
  const file = await exportStoredMedia(
    bytes,
    copy || source.from !== "file" ? `picture-${today()}` : source.file.path,
  );
  const name = original
    ? file.name
    : file.name.replace(/(\.[^.]*)$/u, "-small$1");
  return {
    save: {
      kind: "saveFile",
      // The host refuses a name over 255 characters; the end holds the extension.
      name: name.slice(-255),
      mime: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    },
    note,
  };
}

const maximumMiB = APP_BROWSER_SAVE_MAX_BYTES / (1024 * 1024);

const refusals = {
  "too-large": `It is over ${String(maximumMiB)} MiB, more than Grove can save.`,
  "invalid-request": "The desktop refused it as an invalid file.",
  unavailable: "The desktop can't save files right now. Reload and try again.",
  denied:
    "The download was not allowed. Check your browser's download settings.",
  busy: "Another download is still being saved. Try again in a moment.",
} satisfies Record<
  Exclude<AppBrowserActionRefusal["reason"], "no-user-gesture">,
  string
>;

function isTooLarge(cause: unknown): boolean {
  return (
    (cause instanceof AppError && cause.code === "FILE_TOO_LARGE") ||
    (cause instanceof Error &&
      cause.name === "ProvenanceExportError" &&
      "reason" in cause &&
      cause.reason === "too-large")
  );
}

function useComputer(app: MediaDownloadHost) {
  const computerId = useSyncExternalStore(
    (changed) => app.context.subscribe(changed),
    () => app.context.get().computerId ?? null,
  );
  const canRead = useSyncExternalStore(
    (changed) => app.capabilities.subscribe(changed),
    () => app.capabilities.has(computerReadFile),
  );
  return { computerId, canRead };
}

/** The Download control for one picture or video. */
export function MediaDownloadButton({
  media,
  app,
}: {
  media: ChatMedia;
  app: MediaDownloadHost;
}): React.JSX.Element | null {
  const { computerId, canRead } = useComputer(app);
  const [pending, setPending] = useState(false);
  // A prepared file whose press expired while it was being read.
  const [ready, setReady] = useState<
    Readonly<{ file: Prepared; computerId: string | null }> | undefined
  >();
  const [tooLarge, setTooLarge] = useState(false);
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);
  const source = sourceOf(media, computerId, canRead);
  if (source === null || (tooLarge && media.file?.printId !== undefined))
    return null;
  const held = ready?.computerId === computerId ? ready.file : undefined;
  const label = held
    ? `Save ${media.kind}`
    : source.from === "copy" && !source.original
      ? "Download chat copy of picture (may be smaller)"
      : `Download ${media.kind}`;
  const say = (message: string, variant: "error" | "info" = "error") => {
    showConversationToast(app.ui, { variant, message });
  };
  const failed = (why: string) => {
    say(`The ${media.kind} wasn't downloaded. ${why}`);
  };
  const overCap = () => {
    setTooLarge(true);
    failed(
      media.file?.printId === undefined
        ? refusals["too-large"]
        : `${refusals["too-large"]} Use Open in Prints.`,
    );
  };
  const save = async (file: Prepared) => {
    const outcome = await app.ui.requestBrowserAction(file.save);
    if (outcome.kind !== "refused") {
      setReady(undefined);
      if (file.note !== undefined) say(file.note, "info");
      return;
    }
    // A fresh press on a held file that is still refused cannot succeed.
    if (outcome.reason === "no-user-gesture" && file === held)
      failed("This browser didn't accept the press as yours. Try another one.");
    else if (outcome.reason === "no-user-gesture") {
      setReady({ file, computerId });
      say(
        `The ${media.kind} is ready. Press the button again to save it.`,
        "info",
      );
    } else if (outcome.reason === "too-large") overCap();
    else failed(refusals[outcome.reason]);
  };
  // The cause may name the file: it goes to the person, never to a log.
  const showFailure = (cause: unknown) => {
    if (work.current?.signal.aborted) return;
    if (isTooLarge(cause)) overCap();
    else say(failureMessage(`The ${media.kind} wasn't downloaded`, cause));
  };
  const start = async () => {
    if (source.from === "nowhere") {
      failed(source.why);
      return;
    }
    const controller = new AbortController();
    work.current = controller;
    setPending(true);
    try {
      // A held file is saved inside the press itself, before anything waits.
      const file =
        held ?? (await prepare(media, source, app, controller.signal));
      if (
        source.from === "file" &&
        (app.context.get().computerId ?? null) !== computerId
      ) {
        failed("The open Computer changed while it was read. Try again.");
        return;
      }
      await save(file);
    } finally {
      setPending(false);
    }
  };
  const press = () => void start().catch(showFailure);
  // A video is a row with no picture to hover, so its control says what it does.
  if (media.kind === "video")
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={label}
        loading={pending}
        loadingLabel="Preparing…"
        onClick={press}
      >
        <Download aria-hidden className="size-4" />
        {held ? "Save" : "Download"}
      </Button>
    );
  return (
    <IconButton
      type="button"
      className="grove-media-save"
      data-shown={pending || held !== undefined ? "" : undefined}
      aria-label={label}
      title={label}
      icon={<Download />}
      iconSize="sm"
      size="sm"
      loading={pending}
      loadingLabel={`Preparing ${media.kind}…`}
      onClick={press}
    />
  );
}

/** A picture with its Download control in the corner. */
export function ChatPicture({
  alt,
  copy,
  media,
  app,
}: {
  alt: string;
  copy: Readonly<{ data: string; mimeType: string }>;
  media: ChatMedia;
  app?: MediaDownloadHost | undefined;
}): React.JSX.Element {
  return (
    <div className="grove-media-frame">
      <img
        alt={alt}
        className="max-w-full rounded-box"
        src={`data:${copy.mimeType};base64,${copy.data}`}
        style={{ maxHeight: 320 }}
      />
      {app ? <MediaDownloadButton media={media} app={app} /> : null}
    </div>
  );
}
