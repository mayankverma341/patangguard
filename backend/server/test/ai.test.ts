import { describe, expect, it, vi } from "vitest";
import {
  AiUnavailableError,
  VisionChecker,
  createVisionChecker,
  decideHazardClear,
  extractJson,
  type ImageInput,
  type JsonModel,
} from "../src/ai/index.js";
import { GeminiModel } from "../src/ai/gemini.js";

const img: ImageInput = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/jpeg" };

function fakeModel(reply: string | Error): JsonModel & { calls: { prompt: string; images: ImageInput[] }[] } {
  const calls: { prompt: string; images: ImageInput[] }[] = [];
  return {
    provider: "gemini",
    calls,
    async generateJson(prompt, images) {
      calls.push({ prompt, images });
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
}

describe("VisionChecker", () => {
  it("returns null for everything when AI is off", async () => {
    const off = new VisionChecker(null);
    expect(off.provider).toBe("off");
    expect(await off.prefillChecklist([img])).toBeNull();
    expect(await off.checkHazardCleared(img, img)).toBeNull();
    expect(await off.transliterate(["અ"])).toBeNull();
  });

  it("parses a checklist pre-fill and drops unknown question ids", async () => {
    const m = fakeModel('```json\n{"isBird":true,"answers":{"bleeding":"yes","made_up":"yes"},"confidence":0.8}\n```');
    const out = await new VisionChecker(m).prefillChecklist([img, img, img, img]);
    expect(out).toEqual({ isBird: true, answers: { bleeding: "yes" }, confidence: 0.8 });
    expect(m.calls[0]?.images).toHaveLength(3); // capped at 3 photos
  });

  it("skips the model when there are no photos", async () => {
    const m = fakeModel("{}");
    expect(await new VisionChecker(m).prefillChecklist([])).toBeNull();
    expect(m.calls).toHaveLength(0);
  });

  it("falls back to null on a provider error or a malformed reply", async () => {
    const log = vi.fn();
    expect(await new VisionChecker(fakeModel(new AiUnavailableError("HTTP 429")), log).checkHazardCleared(img, img)).toBeNull();
    expect(await new VisionChecker(fakeModel('{"samePlace":"maybe"}'), log).checkHazardCleared(img, img)).toBeNull();
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("rejects a transliteration with the wrong number of names", async () => {
    expect(await new VisionChecker(fakeModel('["A"]')).transliterate(["અ", "બ"])).toBeNull();
    expect(await new VisionChecker(fakeModel('["A","B"]')).transliterate(["અ", "બ"])).toEqual(["A", "B"]);
  });
});

describe("decideHazardClear", () => {
  it("clears only for same place, no string, enough confidence", () => {
    expect(decideHazardClear({ samePlace: true, stringVisible: false, confidence: 0.9 })).toBe("cleared");
    expect(decideHazardClear({ samePlace: true, stringVisible: false, confidence: 0.5 })).toBe("clear_pending");
    expect(decideHazardClear({ samePlace: false, stringVisible: false, confidence: 0.9 })).toBe("clear_pending");
    expect(decideHazardClear({ samePlace: true, stringVisible: true, confidence: 0.9 })).toBe("clear_pending");
    expect(decideHazardClear(null)).toBe("clear_pending");
  });
});

describe("extractJson", () => {
  it("pulls JSON out of surrounding text", () => {
    expect(extractJson('Sure! {"a":1} hope that helps')).toBe('{"a":1}');
    expect(extractJson("[1,2]")).toBe("[1,2]");
  });
});

describe("GeminiModel", () => {
  it("sends the key in a header and images as inline data", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 }),
    );
    const m = new GeminiModel({ apiKey: "k-123", model: "gemini-test", fetchFn: fetchFn as unknown as typeof fetch });
    expect(await m.generateJson("hi", [img])).toBe('{"ok":true}');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
    expect(url).not.toContain("k-123");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k-123");
    const body = JSON.parse(init.body as string);
    expect(body.contents[0].parts[1].inline_data).toEqual({ mime_type: "image/jpeg", data: "AQID" });
    expect(body.generationConfig.responseMimeType).toBe("application/json");
  });

  it("turns HTTP errors into AiUnavailableError without the response body", async () => {
    const fetchFn = vi.fn(async () => new Response("secret details", { status: 429 }));
    const m = new GeminiModel({ apiKey: "k", model: "g", fetchFn: fetchFn as unknown as typeof fetch });
    await expect(m.generateJson("hi", [])).rejects.toThrow(/HTTP 429$/);
  });
});

describe("createVisionChecker", () => {
  it("defaults to off", async () => {
    expect((await createVisionChecker({})).provider).toBe("off");
  });

  it("reads the Gemini key from Secrets Manager", async () => {
    const readSecret = vi.fn(async () => "key");
    const c = await createVisionChecker({ AI_PROVIDER: "gemini", GEMINI_API_KEY_SECRET_ARN: "arn:x" }, readSecret);
    expect(c.provider).toBe("gemini");
    expect(readSecret).toHaveBeenCalledWith("arn:x");
  });

  it("fails fast on a bad config", async () => {
    await expect(createVisionChecker({ AI_PROVIDER: "gemini" })).rejects.toThrow(/GEMINI_API_KEY_SECRET_ARN/);
    await expect(createVisionChecker({ AI_PROVIDER: "gpt" })).rejects.toThrow(/Unknown AI_PROVIDER/);
  });
});
