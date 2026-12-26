import { failureMessage } from "@fungi.computer/agar/errors";
import { Button } from "@fungi.computer/caps/components/button";
import type { AppRoot, CapabilityDirectory } from "@fungi.computer/agar";
import { openApp } from "@fungi.computer/agar/apps";
import type {
  ParakeetToolItem,
  ParakeetUserMessageItem,
} from "@fungi.computer/parakeet";
import { useState } from "react";
import { showConversationToast } from "./conversation-toast.js";
import { returnedValues } from "./returned-values.js";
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

/** Pictures shown outside the folded tool row. */
function PictureStrip({
  pictures,
}: {
  pictures: readonly { data: string; mimeType: string }[];
}): React.JSX.Element {
  return (
    <div className="flex flex-col items-start gap-2 px-3 py-2">
      {pictures.map((picture, index) => (
        <img
          alt="Image from the Agent's tool"
          className="max-w-full rounded-box"
          key={index}
          src={`data:${picture.mimeType};base64,${picture.data}`}
          style={{ maxHeight: 320 }}
        />
      ))}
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
}: {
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
        <img
          alt="Panel saved in Prints"
          className="max-w-full rounded-box"
          key={index}
          src={`data:${picture.mimeType};base64,${picture.data}`}
          style={{ maxHeight: 320 }}
        />
      ))}
      {name === undefined ? null : <span className="text-sm">{name}</span>}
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
    </div>
  );
}

/**
 * The file a settled approval update saved: its name and, when Prints keeps it,
 * the way to open it there. Grove has no audio or video player, so a song or a
 * clip is this row and never a broken picture.
 */
export function SavedMediaCard({
  media,
  capabilities,
  ui,
}: {
  media: NonNullable<ParakeetUserMessageItem["media"]>;
  capabilities?: CapabilityDirectory | undefined;
  ui: AppRoot["ui"];
}): React.JSX.Element {
  const name = media.path.slice(media.path.lastIndexOf("/") + 1);
  return media.printId !== undefined && capabilities ? (
    <PrintsResultAction
      capabilities={capabilities}
      name={name}
      pictures={[]}
      printId={media.printId}
      ui={ui}
    />
  ) : (
    <div className="px-3 py-2 text-sm">{name}</div>
  );
}

export function ImageResultCard({
  item,
  capabilities,
  ui,
}: {
  item: ParakeetToolItem;
  capabilities?: CapabilityDirectory | undefined;
  ui: AppRoot["ui"];
}): React.JSX.Element | null {
  const collected = collectedPictures(item);
  if (collected.length > 0) return <PictureStrip pictures={collected} />;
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
        {panels.map((panel, index) => (
          <PrintsResultAction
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
        ))}
      </>
    );
  }
  return null;
}
