import { QUESTIONS } from "../triage/severity.js";

export function checklistPrompt(): string {
  const lines = QUESTIONS.map((q) => `- "${q.id}": ${q.en}`).join("\n");
  return `You are helping a member of the public who found an injured bird during the kite festival in Gujarat.
Look at the photo(s) and suggest answers to this checklist. The person will confirm or change every answer.

Questions:
${lines}

Rules:
- Answer "yes" only if it is clearly visible. If it can't be seen in the photo, answer "unsure".
- Set "isBird" to false if the photos don't show a bird.
- "confidence" is 0 to 1 for your answers overall.

Return ONLY JSON in this shape:
{"isBird": true, "answers": {"<question id>": "yes" | "no" | "unsure"}, "confidence": 0.0}`;
}

export function hazardClearPrompt(): string {
  return `Two photos of a road are attached. The first was taken when kite string (manja) was reported hanging
across the road. The second was taken later by someone saying the string has been removed.
Faces may be blurred; ignore that.

Decide:
- "samePlace": do both photos show the same place (same road, buildings, poles, trees)?
- "stringVisible": is any kite string, thread or line still visible across or along the road in the SECOND photo?
- "confidence": 0 to 1 for your answer overall.

Return ONLY JSON: {"samePlace": true, "stringVisible": false, "confidence": 0.0}`;
}

export function transliterationPrompt(names: string[]): string {
  return `Transliterate each Gujarati place or organization name into simple English (Latin script), the way a
Gujarati speaker would write it on a signboard, e.g. "જીવન વાડી ચાર રસ્તા" -> "Jivan Vadi Char Rasta".
Keep words that are already English. Do not translate meanings and do not add words.
Return ONLY a JSON array of strings with the same length and order as the input.

Input:
${JSON.stringify(names)}`;
}
