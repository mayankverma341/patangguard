import { getSecretString } from "../lib/secrets.js";
import { BedrockModel } from "./bedrock.js";
import { GeminiModel } from "./gemini.js";
import { checklistPrompt, hazardClearPrompt, transliterationPrompt } from "./prompts.js";
import {
  AiUnavailableError,
  ChecklistPrefillSchema,
  HazardClearSchema,
  TransliterationSchema,
  type AiProvider,
  type ChecklistPrefill,
  type HazardClearCheck,
  type ImageInput,
  type JsonModel,
} from "./types.js";

export * from "./types.js";

/** Minimum confidence for an automatic "cleared". Below this the report waits for an admin. */
export const HAZARD_CLEAR_MIN_CONFIDENCE = 0.7;

export type HazardClearDecision = "cleared" | "clear_pending";

/**
 * The only AI surface the rest of the app uses. Every method returns null when AI is off or the provider fails,
 * and the caller then takes the manual path (finder fills the checklist, admin approves the clear).
 */
export class VisionChecker {
  constructor(
    private readonly model: JsonModel | null,
    private readonly log: (msg: string) => void = (m) => console.warn(m),
  ) {}

  get provider(): AiProvider {
    return this.model?.provider ?? "off";
  }

  async prefillChecklist(images: ImageInput[]): Promise<ChecklistPrefill | null> {
    if (images.length === 0) return null;
    return this.run("checklist", checklistPrompt(), images.slice(0, 3), (j) => ChecklistPrefillSchema.parse(j));
  }

  async checkHazardCleared(before: ImageInput, after: ImageInput): Promise<HazardClearCheck | null> {
    return this.run("hazard-clear", hazardClearPrompt(), [before, after], (j) => HazardClearSchema.parse(j));
  }

  async transliterate(names: string[]): Promise<string[] | null> {
    const out = await this.run("transliterate", transliterationPrompt(names), [], (j) =>
      TransliterationSchema.parse(j),
    );
    return out && out.length === names.length ? out : null;
  }

  private async run<T>(task: string, prompt: string, images: ImageInput[], parse: (j: unknown) => T): Promise<T | null> {
    if (!this.model) return null;
    try {
      const text = await this.model.generateJson(prompt, images);
      return parse(JSON.parse(extractJson(text)));
    } catch (err) {
      const reason = err instanceof AiUnavailableError ? err.message : `bad response (${(err as Error).name})`;
      this.log(`[ai:${this.model.provider}] ${task} skipped: ${reason}`);
      return null;
    }
  }
}

/** Fixed rule on top of the model's answer: only same place + no string + enough confidence clears. */
export function decideHazardClear(check: HazardClearCheck | null): HazardClearDecision {
  if (check && check.samePlace && !check.stringVisible && check.confidence >= HAZARD_CLEAR_MIN_CONFIDENCE) {
    return "cleared";
  }
  return "clear_pending";
}

/** Models sometimes wrap JSON in ```json fences or add a sentence. Take the outermost object or array. */
export function extractJson(text: string): string {
  const t = text.trim();
  if (t.startsWith("{") || t.startsWith("[")) return t;
  const start = t.search(/[[{]/);
  const end = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  return start >= 0 && end > start ? t.slice(start, end + 1) : t;
}

export interface AiConfig {
  AI_PROVIDER?: string;
  GEMINI_API_KEY_SECRET_ARN?: string;
  GEMINI_MODEL?: string;
  BEDROCK_MODEL_ID?: string;
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const DEFAULT_BEDROCK_MODEL = "apac.amazon.nova-lite-v1:0";

/** Builds the checker from environment variables. AI_PROVIDER=gemini | bedrock | off (default off). */
export async function createVisionChecker(
  env: AiConfig = process.env,
  readSecret: (id: string) => Promise<string> = getSecretString,
): Promise<VisionChecker> {
  const provider = (env.AI_PROVIDER ?? "off").toLowerCase();
  switch (provider) {
    case "gemini": {
      if (!env.GEMINI_API_KEY_SECRET_ARN) throw new Error("AI_PROVIDER=gemini needs GEMINI_API_KEY_SECRET_ARN");
      const apiKey = await readSecret(env.GEMINI_API_KEY_SECRET_ARN);
      return new VisionChecker(new GeminiModel({ apiKey, model: env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL }));
    }
    case "bedrock":
      return new VisionChecker(new BedrockModel(env.BEDROCK_MODEL_ID ?? DEFAULT_BEDROCK_MODEL));
    case "off":
      return new VisionChecker(null);
    default:
      throw new Error(`Unknown AI_PROVIDER "${provider}". Use gemini, bedrock or off.`);
  }
}
