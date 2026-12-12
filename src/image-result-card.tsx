import { failureMessage } from "@fungi.computer/agar/errors";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import { Button } from "@fungi.computer/caps/components/button";
import type { AppRoot, CapabilityDirectory } from "@fungi.computer/agar";
import { openApp } from "@fungi.computer/agar/apps";
import type { ParakeetToolItem } from "@fungi.computer/parakeet";
import { useState } from "react";
import { showConversationToast } from "./conversation-toast.js";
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
const jsonValue = z.json();
type JsonValue = z.output<typeof jsonValue>;
/** A returned value's children: an array's items or an object's values. */
const jsonChildren = z
  .array(jsonValue)
  .or(
    z
      .record(z.string(), jsonValue)
      .transform((record) => Object.values(record)),
  );

/**
 * Every `generateImage` result an execute returned, in order: one result, the
 * recipe's array, or an Agent's own wrapper such as
 * `{ panels: [{ panel, result }] }`. Refusals and other values are skipped;
 * the walk stops three levels down.
 */
function printsPanelsIn(value: JsonValue, depth: number): PrintsPanel[] {
  const panel = printsImageSchema.safeParse(value);
  if (panel.success) return [panel.data];
  if (depth >= 3) return [];
  const children = jsonChildren.safeParse(value);
  return children.success
    ? children.data.flatMap((child) => printsPanelsIn(child, depth + 1))
    : [];
}

/** At most 8 panels, the image collector's per-execute limit. */
const printsPanelsSchema = jsonValue
  .transform((value) => printsPanelsIn(value, 0))
  .pipe(z.array(printsImageSchema).min(1).max(8));

function printsPanels(item: ParakeetToolItem): PrintsPanel[] | undefined {
  if (
    item.name !== "execute" ||
    item.status !== "completed" ||
    item.result === undefined
  )
    return undefined;
  // The text part leads; images an `images.view` in the same execute call
  // pushed follow it as image parts, which Parakeet renders inline.
  const content = item.result.content;
  const head = content.at(0);
  if (
    head?.type !== "text" ||
    content.slice(1).some((part) => part.type !== "image")
  )
    return undefined;
  const value = Schema.decodeUnknownOption(
    Schema.fromJsonString(Schema.Unknown),
  )(head.text);
  if (Option.isNone(value)) return undefined;
  const result = printsPanelsSchema.safeParse(value.value);
  return result.success ? result.data : undefined;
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
  capabilities,
  ui,
}: {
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
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => void open()}
        type="button"
      >
        {pending ? "Opening Prints…" : "Open in Prints"}
      </Button>
    </div>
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
