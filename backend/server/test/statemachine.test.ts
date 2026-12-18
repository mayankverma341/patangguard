import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WorkerMessage } from "../src/worker/caseWorker.js";

const asl = JSON.parse(readFileSync(resolve(process.cwd(), "../../infra/statemachine/case.asl.json"), "utf-8")) as {
  StartAt: string;
  States: Record<string, { Type: string; Next?: string; Default?: string; Choices?: { Next: string }[]; Catch?: { Next: string }[]; Parameters?: { MessageBody?: Record<string, unknown> } }>;
};

describe("case state machine definition", () => {
  it("only points at states that exist, and every state is reachable", () => {
    const names = new Set(Object.keys(asl.States));
    const targets = new Set<string>([asl.StartAt]);
    for (const st of Object.values(asl.States)) {
      for (const t of [st.Next, st.Default, ...(st.Choices ?? []).map((c) => c.Next), ...(st.Catch ?? []).map((c) => c.Next)]) {
        if (t) {
          expect(names, `unknown target ${t}`).toContain(t);
          targets.add(t);
        }
      }
    }
    expect([...names].filter((n) => !targets.has(n))).toEqual([]);
  });

  it("sends only messages the worker understands", () => {
    for (const [name, st] of Object.entries(asl.States)) {
      const body = st.Parameters?.MessageBody;
      if (!body) continue;
      // Replace JSONPath fields ("x.$": "$.x") with sample values.
      const sample = Object.fromEntries(
        Object.entries(body).map(([k, v]) => (k.endsWith(".$") ? [k.slice(0, -2), k === "round.$" ? 1 : "sample-value"] : [k, v])),
      );
      expect(WorkerMessage.safeParse(sample).success, name).toBe(true);
    }
  });

  it("catches the errors the API and worker raise", () => {
    const errors = new Set(Object.values(asl.States).flatMap((s) => (s as { Catch?: { ErrorEquals: string[] }[] }).Catch?.flatMap((c) => c.ErrorEquals) ?? []));
    for (const e of ["States.Timeout", "Dropout", "Cancelled", "CaseNotFound"]) expect(errors).toContain(e);
  });
});
