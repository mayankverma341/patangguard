import { readRepoFile } from "../lib/files.js";

export type Severity = "red" | "yellow" | "green";
export type Answer = "yes" | "no" | "unsure";
/** Must match contracts/checklist.json (checked by a test). */
export type QuestionId =
  | "bleeding"
  | "wing_hanging"
  | "string_on_body"
  | "cannot_stand"
  | "unresponsive"
  | "string_on_wing_or_leg"
  | "cannot_fly"
  | "alert_no_injury";
export type Answers = Partial<Record<QuestionId, Answer>>;

interface Question {
  id: QuestionId;
  severity: Severity;
  en: string;
  gu: string | null;
}
const checklist = JSON.parse(readRepoFile("contracts/checklist.json")) as { questions: Question[] };

export const QUESTIONS = checklist.questions;
export const QUESTION_IDS = QUESTIONS.map((q) => q.id);

/**
 * Fixed routing rules. Only answers the finder confirmed count; an AI pre-fill is never passed in directly.
 *
 * - Any red question answered "yes"     -> red    (treatment centre with a vet listed)
 * - Else any yellow question "yes"      -> yellow (any treatment or collection centre)
 * - Else "alert, no injury" is "yes"
 *   and no other question is "yes"      -> green
 * - Anything else, including a skipped
 *   checklist or "unsure" answers       -> yellow
 */
export function severityFrom(answers: Answers): Severity {
  const yes = (s: Severity) => QUESTIONS.some((q) => q.severity === s && answers[q.id] === "yes");
  if (yes("red")) return "red";
  if (yes("yellow")) return "yellow";
  if (yes("green")) return "green";
  return "yellow";
}
