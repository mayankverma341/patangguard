import { z } from "zod";
import { QUESTION_IDS, type QuestionId } from "../triage/severity.js";

export type AiProvider = "gemini" | "bedrock" | "off";

export interface ImageInput {
  /** Raw image bytes (JPEG or PNG). Hazard photos must already be face-blurred. */
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
}

/** A model that takes a prompt plus images and returns JSON text. One per provider. */
export interface JsonModel {
  readonly provider: Exclude<AiProvider, "off">;
  generateJson(prompt: string, images: ImageInput[]): Promise<string>;
}

const answer = z.enum(["yes", "no", "unsure"]);

export const ChecklistPrefillSchema = z.object({
  isBird: z.boolean(),
  answers: z.record(z.string(), answer).transform((rec) => {
    const out: Partial<Record<QuestionId, z.infer<typeof answer>>> = {};
    for (const id of QUESTION_IDS) if (rec[id]) out[id] = rec[id];
    return out;
  }),
  confidence: z.number().min(0).max(1),
});
export type ChecklistPrefill = z.infer<typeof ChecklistPrefillSchema>;

export const HazardClearSchema = z.object({
  samePlace: z.boolean(),
  stringVisible: z.boolean(),
  confidence: z.number().min(0).max(1),
});
export type HazardClearCheck = z.infer<typeof HazardClearSchema>;

export const TransliterationSchema = z.array(z.string());

/** Thrown when the provider is down, rate-limited or returns something unusable. Callers fall back to the manual path. */
export class AiUnavailableError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AiUnavailableError";
  }
}
