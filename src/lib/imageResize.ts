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

export function jpegName(name: string | null | undefined): string {
  const base = (name ?? "").replace(/\.[a-zA-Z0-9]{1,8}$/, "").trim();
  return `${base || "Photo"}.jpg`;
}

/**
 * Downscale a newly picked photo and re-encode it as JPEG before it is stored.
 * GIFs keep their animation, and an image the device cannot process is stored
 * as picked, as before. Existing attachments are never touched.
 */
export async function prepareImageForAttachment(asset: PickedImage): Promise<PreparedImage> {
  const original: PreparedImage = { uri: asset.uri, name: asset.fileName || "Photo.jpg", mimeType: asset.mimeType || "image/jpeg", cleanup: () => {} };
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
