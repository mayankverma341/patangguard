import { z } from "zod";
import { decideHazardClear, type VisionChecker } from "../ai/index.js";
import { blurBoxes, normalise } from "../lib/blur.js";
import type { FaceDetector, Photos } from "../services/ports.js";
import type { HazardStore } from "../store/types.js";

export const ImageMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("blur_hazard"), hazardId: z.string() }),
  z.object({ type: z.literal("clear_check"), hazardId: z.string() }),
]);

export interface ImageWorkerDeps {
  hazards: HazardStore;
  photos: Photos;
  faces: FaceDetector;
  ai: VisionChecker;
  log?: (m: string) => void;
}

/** Blurs faces in hazard photos, deletes the originals, and runs the "string removed" check. Idempotent. */
export class ImageWorker {
  private readonly log: (m: string) => void;
  constructor(private readonly d: ImageWorkerDeps) {
    this.log = d.log ?? ((m) => console.info(m));
  }

  async handle(raw: unknown): Promise<void> {
    const msg = ImageMessage.parse(raw);
    if (msg.type === "blur_hazard") return this.blurBefore(msg.hazardId);
    return this.checkClear(msg.hazardId);
  }

  /** Normalise → detect faces → blur → store; the unblurred upload is deleted straight after. */
  private async blurred(rawKey: string): Promise<Buffer | null> {
    const bytes = await this.d.photos.getBytes(rawKey);
    if (!bytes) return null;
    const jpeg = await normalise(bytes);
    const boxes = await this.d.faces.detect(jpeg);
    return blurBoxes(jpeg, boxes);
  }

  async blurBefore(hazardId: string): Promise<void> {
    const h = await this.d.hazards.get(hazardId);
    if (!h?.rawKey) return; // already done
    const out = await this.blurred(h.rawKey);
    const photoKey = `hazards/${hazardId}/before.jpg`;
    if (out) await this.d.photos.putBytes(photoKey, out, "image/jpeg");
    await this.d.hazards.update(hazardId, out ? { photoKey } : {}, ["active", "clear_pending", "cleared"], ["rawKey"]);
    await this.d.photos.delete(h.rawKey);
    this.log(`[image] hazard ${hazardId}: before-photo ${out ? "blurred" : "missing"}`);
  }

  async checkClear(hazardId: string): Promise<void> {
    const h = await this.d.hazards.get(hazardId);
    if (!h || h.status !== "clear_pending" || !h.clearRawKey) return;
    const after = await this.blurred(h.clearRawKey);
    const clearPhotoKey = `hazards/${hazardId}/after.jpg`;
    if (after) await this.d.photos.putBytes(clearPhotoKey, after, "image/jpeg");
    await this.d.photos.delete(h.clearRawKey);

    // Same place and no string visible? Only a confident yes clears it; anything else waits for an admin.
    const before = h.photoKey ? await this.d.photos.getBytes(h.photoKey) : null;
    const check =
      before && after
        ? await this.d.ai.checkHazardCleared({ bytes: before, mimeType: "image/jpeg" }, { bytes: after, mimeType: "image/jpeg" })
        : null;
    const decision = decideHazardClear(check);
    await this.d.hazards.update(
      hazardId,
      { ...(after ? { clearPhotoKey } : {}), aiResult: check ?? { skipped: true }, ...(decision === "cleared" ? { status: "cleared" } : {}) },
      ["clear_pending"],
      ["clearRawKey"],
    );
    this.log(`[image] hazard ${hazardId}: clear check → ${decision}`);
  }
}
