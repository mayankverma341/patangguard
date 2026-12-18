import { AiUnavailableError, type ImageInput, type JsonModel } from "./types.js";

export interface GeminiOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/** Gemini API (generateContent) over plain HTTPS. The key goes in a header, never in the URL. */
export class GeminiModel implements JsonModel {
  readonly provider = "gemini" as const;
  private readonly base: string;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly opts: GeminiOptions) {
    this.base = opts.baseUrl ?? "https://generativelanguage.googleapis.com";
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  async generateJson(prompt: string, images: ImageInput[]): Promise<string> {
    const parts = [
      { text: prompt },
      ...images.map((img) => ({
        inline_data: { mime_type: img.mimeType, data: Buffer.from(img.bytes).toString("base64") },
      })),
    ];
    const url = `${this.base}/v1beta/models/${encodeURIComponent(this.opts.model)}:generateContent`;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.opts.apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0, responseMimeType: "application/json" },
        }),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 20_000),
      });
    } catch (err) {
      throw new AiUnavailableError("Gemini request failed", err);
    }
    if (!res.ok) {
      // Don't include the response body: it can echo request details.
      throw new AiUnavailableError(`Gemini returned HTTP ${res.status}`);
    }
    const body = (await res.json()) as GeminiResponse;
    if (body.promptFeedback?.blockReason) {
      throw new AiUnavailableError(`Gemini blocked the prompt: ${body.promptFeedback.blockReason}`);
    }
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text) throw new AiUnavailableError("Gemini returned no text");
    return text;
  }
}
