import { describe, expect, it } from "vitest";
import { buildMessage, waNumber, waUrl, type WhatsAppLabels } from "./whatsapp";

const labels: WhatsAppLabels = {
  found: "Injured bird found",
  location: "Location",
  severity: "Severity",
  photo: "Photo",
  case: "Case",
  finder: "Finder",
  sentFrom: "Sent from PatangGuard",
  severityNames: { red: "Urgent", yellow: "Needs care", green: "Mild" },
};

describe("waNumber", () => {
  it("adds the 91 prefix to Indian mobiles and rejects others", () => {
    expect(waNumber("8320002000")).toBe("918320002000");
    expect(waNumber("+91 98765 43210")).toBe("919876543210");
    expect(waNumber("1926")).toBeNull();
    expect(waNumber("07926304477")).toBeNull();
  });
});

describe("buildMessage", () => {
  it("has the location link and only the parts that are known", () => {
    expect(buildMessage({ lat: 23.0430686, lng: 72.6695824 }, labels)).toBe(
      "Injured bird found\nLocation: https://maps.google.com/?q=23.04307,72.66958\nSent from PatangGuard",
    );
  });

  it("includes case, severity, photo link and finder phone when given", () => {
    const m = buildMessage(
      { lat: 23, lng: 72.5, caseId: "PG-4821", severity: "red", photoUrl: "https://x/p/abc", finderPhone: "9876543210" },
      labels,
    );
    expect(m.split("\n")).toEqual([
      "Injured bird found – PatangGuard Case PG-4821",
      "Severity: Urgent",
      "Location: https://maps.google.com/?q=23.00000,72.50000",
      "Photo: https://x/p/abc",
      "Finder: +91 9876543210",
      "Sent from PatangGuard",
    ]);
  });
});

describe("waUrl", () => {
  it("URL-encodes the text, including Gujarati", () => {
    expect(waUrl("8320002000", "ઘાયલ પક્ષી\nLocation")).toBe(
      "https://wa.me/918320002000?text=%E0%AA%98%E0%AA%BE%E0%AA%AF%E0%AA%B2%20%E0%AA%AA%E0%AA%95%E0%AB%8D%E0%AA%B7%E0%AB%80%0ALocation",
    );
    expect(waUrl("8320002000")).toBe("https://wa.me/918320002000");
  });
});
