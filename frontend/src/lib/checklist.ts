import checklist from "../../../contracts/checklist.json";
import type { Severity } from "./centres";
import type { Answer, Answers } from "./api";

export const QUESTIONS = checklist.questions as { id: string; severity: Severity; en: string; gu: string | null }[];

/** Same fixed rules as the server (backend/server/src/triage/severity.ts), for the live preview only. */
export function severityPreview(answers: Answers): Severity {
  const yes = (s: Severity) => QUESTIONS.some((q) => q.severity === s && answers[q.id] === "yes");
  if (yes("red")) return "red";
  if (yes("yellow")) return "yellow";
  if (yes("green")) return "green";
  return "yellow";
}

export type { Answer };
