import checklist from "../../../../contracts/checklist.json" with { type: "json" };

export type Severity = "red" | "yellow" | "green";
export type Answer = "yes" | "no" | "unsure";
export type QuestionId = (typeof checklist.questions)[number]["id"];
export type Answers = Partial<Record<QuestionId, Answer>>;

export const QUESTIONS = checklist.questions;
export const QUESTION_IDS = QUESTIONS.map((q) => q.id) as QuestionId[];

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
  const yes = (s: Severity) => QUESTIONS.some((q) => q.severity === s && answers[q.id as QuestionId] === "yes");
  if (yes("red")) return "red";
  if (yes("yellow")) return "yellow";
  if (yes("green")) return "green";
  return "yellow";
}
