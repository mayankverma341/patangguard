import { describe, expect, it } from "vitest";
import en from "./locales/en/translation.json";
import gu from "./locales/gu/translation.json";

function flat(o: object, p = ""): Record<string, string> {
  return Object.entries(o).reduce<Record<string, string>>((acc, [k, v]) => {
    if (typeof v === "string") acc[p + k] = v;
    else Object.assign(acc, flat(v as object, `${p}${k}.`));
    return acc;
  }, {});
}

describe("translations", () => {
  it("Gujarati has exactly the English keys and the same placeholders", () => {
    const e = flat(en);
    const g = flat(gu);
    expect(Object.keys(g).sort()).toEqual(Object.keys(e).sort());
    const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const k of Object.keys(e)) expect(ph(g[k]!), k).toEqual(ph(e[k]!));
  });
});
