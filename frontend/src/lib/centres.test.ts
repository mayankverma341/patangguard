import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { displayName, distanceKm, eligibleFor, layerOf, nearest, toCentres, type CentreCollection } from "./centres";

const fc = JSON.parse(readFileSync(resolve(process.cwd(), "../data/centres.geojson"), "utf-8")) as CentreCollection;
const centres = toCentres(fc);
const ahmedabad = { lat: 23.0225, lng: 72.5714 };

describe("routing rules", () => {
  it("sends red only to treatment centres with a vet listed", () => {
    expect(eligibleFor("red", { kind: "treatment", vets: 1 })).toBe(true);
    expect(eligibleFor("red", { kind: "treatment", vets: 0 })).toBe(false);
    expect(eligibleFor("red", { kind: "collection", vets: 3 })).toBe(false);
  });

  it("sends yellow and green to any treatment or collection centre, never a control room", () => {
    for (const s of ["yellow", "green"] as const) {
      expect(eligibleFor(s, { kind: "treatment", vets: 0 })).toBe(true);
      expect(eligibleFor(s, { kind: "collection", vets: 0 })).toBe(true);
      expect(eligibleFor(s, { kind: "control_room", vets: 0 })).toBe(false);
    }
  });

  it("maps centres to the four map layers", () => {
    expect(layerOf({ kind: "treatment", vets: 2 })).toBe("treatmentVet");
    expect(layerOf({ kind: "treatment", vets: 0 })).toBe("treatmentNoVet");
    expect(layerOf({ kind: "collection", vets: 0 })).toBe("collection");
    expect(layerOf({ kind: "control_room", vets: 0 })).toBe("controlRoom");
  });
});

describe("nearest", () => {
  it("finds vet centres near Ahmedabad, sorted by distance", () => {
    const near = nearest(centres, ahmedabad, 3, (c) => eligibleFor("red", c));
    expect(near).toHaveLength(3);
    expect(near.every((c) => c.kind === "treatment" && c.vets > 0)).toBe(true);
    expect(near[0]!.km).toBeLessThanOrEqual(near[2]!.km);
    expect(near[0]!.km).toBeLessThan(10);
  });

  it("computes great-circle distance", () => {
    expect(distanceKm(ahmedabad, { lat: 22.3072, lng: 73.1812 })).toBeCloseTo(100, -1); // Vadodara ~100 km
  });
});

describe("displayName", () => {
  it("uses the language's name and tidies line breaks and quotes", () => {
    expect(displayName({ nameGu: '"અ\nબ"', nameEn: "A, B" }, "gu")).toBe("અ, બ");
    expect(displayName({ nameGu: "અ", nameEn: "A" }, "en")).toBe("A");
    expect(displayName({ nameGu: "અ", nameEn: null }, "en")).toBe("અ");
  });
});
