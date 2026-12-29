import { failureMessage } from "@fungi.computer/agar/errors";
import { Button } from "@fungi.computer/caps/components/button";
import { cn } from "@fungi.computer/caps/lib/cn";
import type { AppRoot, CapabilityDirectory } from "@fungi.computer/agar";
import { openApp } from "@fungi.computer/agar/apps";
import type {
  ParakeetToolItem,
  ParakeetUserMessageItem,
} from "@fungi.computer/parakeet";
import { useState } from "react";
import { showConversationToast } from "./conversation-toast.js";
import { returnedValues } from "./returned-values.js";
import {
  ChatPicture,
  MediaDownloadButton,
  type ChatMedia,
  type MediaDownloadHost,
} from "./media-download.js";
import { z } from "zod";

/**
 * Prints' image generation result is a recognition hint, never file authority.
 * Prints resolves `printId` itself. Parakeet renders unrelated image content
 * parts, including `images.view`, without needing a generation result.
 */
const printsImageSchema = z.object({
  printId: z.string().min(1).max(256),
  destination: z.strictObject({
    computerId: z.string().min(1),
    path: z.string().min(1),
  }),
  format: z.enum(["png", "jpeg", "gif", "webp"]),
});
type PrintsPanel = z.output<typeof printsImageSchema>;
/**
 * The Prints panels a finished `execute` returned: at most 8, the image
 * collector's per-execute limit.
 */
function printsPanels(item: ParakeetToolItem): PrintsPanel[] | undefined {
  // The text part leads; images an `images.view` in the same execute call
  // pushed follow it as image parts, which Parakeet renders inline.
  if (item.result?.content.slice(1).some((part) => part.type !== "image"))
    return undefined;
  const panels = returnedValues(item, printsImageSchema);
  return panels.length > 0 && panels.length <= 8 ? panels : undefined;
}

/** Whether the card shows this tool result's picture, so the tool body must not repeat it. */
export function claimsPrintsPanel(item: ParakeetToolItem): boolean {
  return printsPanels(item) !== undefined;
}

/**
 * The pictures a finished `execute` collected (`files.read` or `images.view`
 * on an image), when the result is not a Prints panel. The tool row is folded
 * until opened, so without this an Agent that reads back the image it just
 * made leaves the person with only its words.
 */
function collectedPictures(
  item: ParakeetToolItem,
): readonly { data: string; mimeType: string }[] {
  if (
    item.name !== "execute" ||
    item.status !== "completed" ||
    item.result === undefined ||
    printsPanels(item) !== undefined
  )
    return [];
  return item.result.content.flatMap((part) =>
    part.type === "image" ? [part] : [],
  );
}

/** Whether the card shows this tool result's collected pictures, so the tool body must not repeat them. */
export function claimsCollectedPictures(item: ParakeetToolItem): boolean {
  return collectedPictures(item).length > 0;
}

/**
 * The file each collected picture was read from, as `files.read` names it in
 * what the call returned: a reference to save from, never file authority.
 */
const readCaptionSchema = z.object({
  path: z.string().min(1).max(4_096),
  image: z.object({
    ref: z.string().regex(/^img_\d+$/u),
    shrunk: z.string().optional(),
  }),
  file: z
    .object({
      computerId: z.string().min(1).max(256),
      path: z.string().min(1).max(4_096),
    })
    .optional(),
  note: z.string().optional(),
});

/** Pictures shown outside the folded tool row. */
function PictureStrip({
  item,
  pictures,
  app,
}: {
  item: ParakeetToolItem;
  pictures: readonly { data: string; mimeType: string }[];
  app?: MediaDownloadHost | undefined;
}): React.JSX.Element {
  const reads = returnedValues(item, readCaptionSchema);
  return (
    <div className="flex flex-col items-start gap-2 px-3 py-2">
      {pictures.map((picture, index) => {
        const read = reads.find(
          ({ image }) => image.ref === `img_${String(index)}`,
        );
        return (
          <ChatPicture
            alt="Image from the Agent's tool"
            app={app}
            copy={picture}
            key={index}
            media={{
              kind: "picture",
              copy: picture,
              file: read && (read.file ?? { path: read.path }),
              copyIsOriginal:
                read !== undefined && read.image.shrunk === undefined,
              copyIsStale: read?.note !== undefined,
            }}
          />
        );
      })}
    </div>
  );
}

/** One Prints panel's "Open in Prints" action, through the media role. */
function PrintsResultAction({
  printId,
  pictures,
  name,
  capabilities,
  ui,
  app,
  file,
  row,
}: {
  app?: MediaDownloadHost | undefined;
  /** The one saved file the single picture shows. */
  file?: ChatMedia["file"];
  /** A saved file with no picture of its own: its Download sits in the row. */
  row?: ChatMedia | undefined;
  /** The saved file's name, when the row is all there is to show. */
  name?: string;
  printId: string;
  pictures: readonly { data: string; mimeType: string }[];
  capabilities: CapabilityDirectory;
  ui: AppRoot["ui"];
}): React.JSX.Element {
  const [pending, setPending] = useState(false);
  const open = async () => {
    setPending(true);
    try {
      await openApp(capabilities, {
        role: "media",
        intent: {
          kind: "navigate",
          params: [{ key: "print", value: printId }],
        },
      });
    } catch (cause) {
      console.error("Chat print navigation failed", cause);
      showConversationToast(ui, {
        variant: "error",
        message: failureMessage("Prints could not be opened", cause),
      });
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-2 px-3 py-2">
      {/* The collapsed tool row hides its images, so the panel shows here. */}
      {pictures.map((picture, index) => (
        <ChatPicture
          alt="Panel saved in Prints"
          app={app}
          copy={picture}
          key={index}
          media={{ kind: "picture", copy: picture, file }}
        />
      ))}
      {name === undefined ? null : <span className="text-sm">{name}</span>}
      <div
        className={cn(
          "flex items-center gap-2",
          row?.kind === "video" && "grove-media-row",
        )}
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => void open()}
          type="button"
          loading={pending}
          loadingLabel="Opening Prints…"
        >
          Open in Prints
        </Button>
        {row && app ? <MediaDownloadButton app={app} media={row} /> : null}
      </div>
    </div>
  );
}

/**
 * The file a settled approval update saved: its name, its Download for a
 * picture or video and, when Prints keeps it, the way to open it there. Grove
 * has no audio or video player, so a song or a clip is this row and never a
 * broken picture.
 */
export function SavedMediaCard({
  media,
  capabilities,
  ui,
  app,
}: {
  media: NonNullable<ParakeetUserMessageItem["media"]>;
  app?: MediaDownloadHost | undefined;
  capabilities?: CapabilityDirectory | undefined;
  ui: AppRoot["ui"];
}): React.JSX.Element {
  const name = media.path.slice(media.path.lastIndexOf("/") + 1);
  const row: ChatMedia | undefined =
    media.format === "mp3"
      ? undefined
      : { kind: media.format === "mp4" ? "video" : "picture", file: media };
  return media.printId !== undefined && capabilities ? (
    <PrintsResultAction
      app={app}
      row={row}
      capabilities={capabilities}
      name={name}
      pictures={[]}
      printId={media.printId}
      ui={ui}
    />
  ) : (
    <div
      className={cn(
        "flex items-center gap-2 px-3 text-sm",
        row?.kind === "video" ? "grove-media-row" : "py-2",
      )}
    >
      <span className="min-w-0 truncate" title={name}>
        {name}
      </span>
      {row && app ? <MediaDownloadButton app={app} media={row} /> : null}
    </div>
  );
}

export function ImageResultCard({
  item,
  capabilities,
  ui,
  app,
}: {
  item: ParakeetToolItem;
  app?: MediaDownloadHost | undefined;
  capabilities?: CapabilityDirectory | undefined;
  ui: AppRoot["ui"];
}): React.JSX.Element | null {
  const collected = collectedPictures(item);
  if (collected.length > 0)
    return <PictureStrip app={app} item={item} pictures={collected} />;
  const panels = printsPanels(item);
  if (panels && capabilities) {
    const pictures = (item.result?.content ?? []).flatMap((part) =>
      part.type === "image" ? [part] : [],
    );
    // The recipe reads each panel's file in panel order, so one picture per
    // panel pairs by position; any other count shows them all with panel 1.
    const paired = pictures.length === panels.length;
    return (
      <>
        {panels.map((panel, index) => {
          const file = { ...panel.destination, printId: panel.printId };
          return (
            <PrintsResultAction
              app={app}
              file={paired ? file : undefined}
              key={panel.printId}
              printId={panel.printId}
              pictures={
                paired
                  ? pictures.slice(index, index + 1)
                  : index === 0
                    ? pictures
                    : []
              }
              capabilities={capabilities}
              ui={ui}
            />
          );
        })}
      </>
    );
  }
  return null;
}
