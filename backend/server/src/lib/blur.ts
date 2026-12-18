import sharp from "sharp";
import type { FaceBox } from "../services/ports.js";

/** Longest side after normalising. Keeps Rekognition under its 5 MB byte limit and photos light for 2G/3G. */
export const MAX_SIDE = 1600;

/**
 * Rotates by EXIF, shrinks to MAX_SIDE and re-encodes as JPEG. sharp drops all metadata by default,
 * so GPS coordinates and the phone model in EXIF never reach the public photo.
 */
export async function normalise(input: Uint8Array): Promise<Buffer> {
  return sharp(input)
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}

/** Heavily blurs each face box (padded by 20%) in an already normalised JPEG. */
export async function blurBoxes(jpeg: Buffer, boxes: FaceBox[]): Promise<Buffer> {
  if (boxes.length === 0) return jpeg;
  const { width = 0, height = 0 } = await sharp(jpeg).metadata();
  const patches = await Promise.all(
    boxes.map(async (b) => {
      const padW = b.width * 0.2;
      const padH = b.height * 0.2;
      const left = Math.max(0, Math.floor((b.left - padW) * width));
      const top = Math.max(0, Math.floor((b.top - padH) * height));
      const w = Math.min(width - left, Math.ceil((b.width + 2 * padW) * width));
      const h = Math.min(height - top, Math.ceil((b.height + 2 * padH) * height));
      if (w < 2 || h < 2) return null;
      const sigma = Math.max(8, Math.round(Math.max(w, h) / 6));
      const input = await sharp(jpeg).extract({ left, top, width: w, height: h }).blur(sigma).toBuffer();
      return { input, left, top };
    }),
  );
  return sharp(jpeg)
    .composite(patches.filter((p) => p !== null))
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}
