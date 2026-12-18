import { openDB, type DBSchema } from "idb";
import { reportCase, uploadPhoto, type Answers } from "./api";
import { saveMyCase, type MyCase } from "./myCases";

/** A report that couldn't be sent (no network). Photos are kept as blobs in IndexedDB. */
export interface PendingReport {
  id: string;
  createdAt: string;
  lat: number;
  lng: number;
  phone: string;
  answers: Answers;
  photos: Blob[];
}

interface Schema extends DBSchema {
  reports: { key: string; value: PendingReport };
}

const db = () =>
  openDB<Schema>("patangguard", 1, {
    upgrade(d) {
      d.createObjectStore("reports", { keyPath: "id" });
    },
  });

export async function queueReport(r: Omit<PendingReport, "id" | "createdAt">): Promise<PendingReport> {
  const item = { ...r, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  await (await db()).put("reports", item);
  return item;
}

export async function pendingCount(): Promise<number> {
  return (await db()).count("reports");
}

/** Sends a report: uploads photos, creates the case, remembers it on this device. */
export async function sendReport(
  r: Omit<PendingReport, "id" | "createdAt">,
  aiPrefill?: unknown,
  /** Photos already uploaded for AI suggestions aren't uploaded twice. */
  uploaded?: Map<Blob, string>,
): Promise<MyCase> {
  const photoKeys: string[] = [];
  for (const p of r.photos) photoKeys.push(uploaded?.get(p) ?? (await uploadPhoto(p)));
  const res = await reportCase({ lat: r.lat, lng: r.lng, phone: r.phone, answers: r.answers, photoKeys, aiPrefill });
  const mine: MyCase = {
    caseId: res.caseId,
    token: res.token,
    code: res.code,
    createdAt: new Date().toISOString(),
    lat: r.lat,
    lng: r.lng,
    photoUrl: res.photoUrl,
  };
  saveMyCase(mine);
  return mine;
}

let flushing: Promise<MyCase[]> | null = null;

/** Tries to send every queued report. Safe to call often; runs one flush at a time. */
export function flushQueue(): Promise<MyCase[]> {
  flushing ??= (async () => {
    const sent: MyCase[] = [];
    try {
      const d = await db();
      for (const r of await d.getAll("reports")) {
        try {
          sent.push(await sendReport(r));
          await d.delete("reports", r.id);
        } catch (e) {
          if (e instanceof TypeError) break; // still offline
          // A rejected report (e.g. validation) would never succeed; drop it so it doesn't block the rest.
          await d.delete("reports", r.id);
        }
      }
    } finally {
      flushing = null;
    }
    return sent;
  })();
  return flushing;
}

/** Network errors from fetch are TypeErrors; anything else is an answer from the server. */
export const isOffline = (e: unknown) => e instanceof TypeError || !navigator.onLine;
