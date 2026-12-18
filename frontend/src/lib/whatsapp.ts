import type { Severity } from "./centres";

export interface WhatsAppLabels {
  found: string;
  location: string;
  severity: string;
  photo: string;
  case: string;
  finder: string;
  sentFrom: string;
  severityNames: Record<Severity, string>;
}

export interface ReportDetails {
  lat: number;
  lng: number;
  caseId?: string;
  severity?: Severity;
  photoUrl?: string;
  finderPhone?: string;
}

/** wa.me wants the full international number with no "+" or spaces. Indian mobiles get the 91 prefix. */
export function waNumber(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d.slice(2))) return d;
  return null;
}

/**
 * wa.me can only prefill text, not attach a photo, so the photo goes in as a link.
 * Coordinates are rounded to 5 decimals (about 1 m).
 */
export function buildMessage(r: ReportDetails, l: WhatsAppLabels): string {
  const head = r.caseId ? `${l.found} – PatangGuard ${l.case} ${r.caseId}` : l.found;
  const lines = [head];
  if (r.severity) lines.push(`${l.severity}: ${l.severityNames[r.severity]}`);
  lines.push(`${l.location}: https://maps.google.com/?q=${r.lat.toFixed(5)},${r.lng.toFixed(5)}`);
  if (r.photoUrl) lines.push(`${l.photo}: ${r.photoUrl}`);
  if (r.finderPhone) lines.push(`${l.finder}: +91 ${r.finderPhone}`);
  lines.push(l.sentFrom);
  return lines.join("\n");
}

export function waUrl(phone: string, text?: string): string | null {
  const n = waNumber(phone);
  if (!n) return null;
  return text ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : `https://wa.me/${n}`;
}
