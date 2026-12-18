/** "25 minutes ago", "3 hours ago" in the UI language (Gujarati included). */
export function timeAgo(iso: string, lang: string, now = Date.now()): string {
  const s = Math.round((Date.parse(iso) - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(lang === "gu" ? "gu-IN" : "en-IN", { numeric: "auto" });
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(s, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
}

export function formatMinutes(seconds: number | null): string | null {
  return seconds === null ? null : String(Math.max(1, Math.round(seconds / 60)));
}
