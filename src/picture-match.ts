/**
 * Whether a file is the picture a chat copy shows. A host shrinks the copy and
 * re-encodes it, so no hash can match: both are decoded and compared at the
 * copy's size. Anything that cannot be decoded and compared does not match.
 */

/** Pixels are averaged over squares this wide, to forgive the re-encode. */
const block = 4;
/** An honest shrink stays under 24; one changed word is over 50. */
const worstBlockLimit = 36;
/** An honest shrink stays under 6, of 255. */
const averageLimit = 12;
/**
 * The most pixels decoded to check a file, about 256 MB. Our generators reach
 * 16 million and phone cameras 50 million.
 */
const maximumPixels = 64_000_000;

export type Pixels = Readonly<{
  data: Uint8ClampedArray;
  width: number;
  height: number;
}>;

/** Two equally sized RGBA pictures look the same. */
export function samePixels(a: Pixels, b: Pixels): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  let total = 0;
  for (let top = 0; top < a.height; top += block)
    for (let left = 0; left < a.width; left += block) {
      const difference = [0, 0, 0];
      let count = 0;
      for (let y = top; y < Math.min(top + block, a.height); y += 1)
        for (let x = left; x < Math.min(left + block, a.width); x += 1) {
          for (const channel of [0, 1, 2]) {
            const at = (y * a.width + x) * 4 + channel;
            const delta = (a.data[at] ?? 0) - (b.data[at] ?? 0);
            difference[channel] = (difference[channel] ?? 0) + delta;
            total += Math.abs(delta);
          }
          count += 1;
        }
      if (difference.some((sum) => Math.abs(sum) / count > worstBlockLimit))
        return false;
    }
  return total / (a.width * a.height * 3) <= averageLimit;
}

/** More frames than the one compared: GIF, animated PNG or animated WebP. */
async function mayMove(file: Blob): Promise<boolean> {
  const text = new TextDecoder("latin1").decode(await file.arrayBuffer());
  if (text.startsWith("GIF8")) return true;
  if (text.startsWith("\u0089PNG")) return text.includes("acTL");
  return text.slice(8, 12) === "WEBP" && text.includes("ANIM");
}

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const context = element.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot compare pictures");
  // Transparency is compared over white.
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  return { element, context };
}

/** The picture at the given size, halved in steps so fine detail averages out. */
function pixelsAt(picture: ImageBitmap, width: number, height: number): Pixels {
  let source: CanvasImageSource = picture;
  let size = { width: picture.width, height: picture.height };
  while (size.width / 2 >= width && size.height / 2 >= height) {
    size = {
      width: Math.round(size.width / 2),
      height: Math.round(size.height / 2),
    };
    const half = canvas(size.width, size.height);
    half.context.drawImage(source, 0, 0, size.width, size.height);
    source = half.element;
  }
  const last = canvas(width, height);
  last.context.drawImage(source, 0, 0, width, height);
  return {
    data: last.context.getImageData(0, 0, width, height).data,
    width,
    height,
  };
}

/** Read from the header, so a picture too large to decode never is. */
async function smallEnough(file: Blob): Promise<boolean> {
  const { imageSize } = await import("image-size");
  const { type, width, height } = imageSize(
    new Uint8Array(await file.arrayBuffer()),
  );
  // Only kinds whose header states the size the browser will decode.
  return (
    ["png", "jpg", "webp"].includes(type ?? "") &&
    width * height <= maximumPixels
  );
}

async function compare(original: Blob, copy: Blob): Promise<boolean> {
  if ((await mayMove(original)) || !(await smallEnough(original))) return false;
  const full = await createImageBitmap(original);
  const shown = await createImageBitmap(copy);
  const { width, height } = shown;
  // A shrunk copy is no larger and keeps the shape, to the rounded pixel.
  if (
    width > full.width ||
    height > full.height ||
    Math.abs(width * full.height - height * full.width) >
      Math.max(full.width, full.height)
  )
    return false;
  return samePixels(
    pixelsAt(full, width, height),
    pixelsAt(shown, width, height),
  );
}

/** The original is the picture the copy shows. */
export function showsSamePicture(original: Blob, copy: Blob): Promise<boolean> {
  // Failing to compare is an answer: the original stays unverified.
  return compare(original, copy).then(
    (same) => same,
    () => false,
  );
}
