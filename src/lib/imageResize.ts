import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

/** Long edge for new photo attachments: sharp on a phone, a fraction of a camera original. */
export const MAX_IMAGE_EDGE = 2048;
export const IMAGE_JPEG_QUALITY = 0.8;

export interface PickedImage { uri: string; width?: number; height?: number; fileName?: string | null; mimeType?: string | null }
export interface PreparedImage { uri: string; name: string; mimeType: string; cleanup: () => void }

/** The resize that fits the long edge within `max`, or null when the image already fits. */
export function downscaleSize(width: number | undefined, height: number | undefined, max = MAX_IMAGE_EDGE): { width: number } | { height: number } | null {
  if (!width || !height || width <= 0 || height <= 0 || Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

/** "Photo 2026-12-03" in local time, for photos whose own name says nothing. */
export function datedPhotoName(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `Photo ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * The Android photo picker and the camera hand over media IDs ("68") or
 * random cache names instead of the real file name. Those are replaced with
 * a dated name; anything a person could recognise is kept.
 */
function readableBase(base: string, now: Date): string {
  const meaningless = !base || /^\d+$/.test(base) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(base);
  return meaningless ? datedPhotoName(now) : base;
}

export function jpegName(name: string | null | undefined, now = new Date()): string {
  const base = (name ?? "").replace(/\.[a-zA-Z0-9]{1,8}$/, "").trim();
  return `${readableBase(base, now)}.jpg`;
}

/** The picked file's name with its own extension, used when the image is stored as picked. */
export function pickedName(name: string | null | undefined, mimeType: string, now = new Date()): string {
  const trimmed = (name ?? "").trim();
  const extension = trimmed.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1] ?? (mimeType.split("/")[1] || "jpg");
  return `${readableBase(trimmed.replace(/\.[a-zA-Z0-9]{1,8}$/, ""), now)}.${extension}`;
}

/**
 * Downscale a newly picked photo and re-encode it as JPEG before it is stored.
 * GIFs keep their animation, and an image the device cannot process is stored
 * as picked, as before. Existing attachments are never touched.
 */
export async function prepareImageForAttachment(asset: PickedImage): Promise<PreparedImage> {
  const mimeType = asset.mimeType || "image/jpeg";
  const original: PreparedImage = { uri: asset.uri, name: pickedName(asset.fileName, mimeType), mimeType, cleanup: () => {} };
  if (original.mimeType === "image/gif") return original;
  const context = ImageManipulator.manipulate(asset.uri);
  const rendered: { release(): void }[] = [];
  try {
    const known = downscaleSize(asset.width, asset.height);
    if (known) context.resize(known);
    let image = await context.renderAsync();
    rendered.push(image);
    // Pickers can omit dimensions; check the decoded image before saving.
    const late = known ? null : downscaleSize(image.width, image.height);
    if (late) {
      image = await context.resize(late).renderAsync();
      rendered.push(image);
    }
    const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: IMAGE_JPEG_QUALITY });
    return {
      uri: result.uri, name: jpegName(asset.fileName), mimeType: "image/jpeg",
      cleanup: () => { try { new File(result.uri).delete(); } catch { /* Cache cleanup is best effort. */ } },
    };
  } catch {
    return original;
  } finally {
    for (const item of rendered) item.release();
    context.release();
  }
}
