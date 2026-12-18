import { describe, expect, it } from "vitest";
import { severityFrom } from "../src/triage/severity.js";

describe("severityFrom", () => {
  it("is red when any red sign is confirmed", () => {
    expect(severityFrom({ bleeding: "yes" })).toBe("red");
    expect(severityFrom({ cannot_fly: "yes", unresponsive: "yes" })).toBe("red");
  });

  it("is yellow for string on a wing or leg without red signs", () => {
    expect(severityFrom({ string_on_wing_or_leg: "yes", bleeding: "no" })).toBe("yellow");
  });

  it("is green only when the bird is alert and nothing else is confirmed", () => {
    expect(severityFrom({ alert_no_injury: "yes" })).toBe("green");
    expect(severityFrom({ alert_no_injury: "yes", cannot_fly: "yes" })).toBe("yellow");
  });

  it("treats a skipped checklist or unsure answers as yellow", () => {
    expect(severityFrom({})).toBe("yellow");
    expect(severityFrom({ bleeding: "unsure", alert_no_injury: "unsure" })).toBe("yellow");
  });
});

describe("checklist contract", () => {
  it("has exactly the question ids the TypeScript type lists", async () => {
    const { QUESTION_IDS } = await import("../src/triage/severity.js");
    expect([...QUESTION_IDS].sort()).toEqual(
      ["alert_no_injury", "bleeding", "cannot_fly", "cannot_stand", "string_on_body", "string_on_wing_or_leg", "unresponsive", "wing_hanging"],
    );
  });
});
