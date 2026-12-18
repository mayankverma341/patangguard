/** Reports made on this device. The finder has no account, so the case token lives here. */
export interface MyCase {
  caseId: string;
  token: string;
  code: string;
  createdAt: string;
  lat: number;
  lng: number;
  photoUrl?: string;
}

const KEY = "pg.myCases";

export function listMyCases(): MyCase[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as MyCase[];
  } catch {
    return [];
  }
}

export function saveMyCase(c: MyCase): void {
  const rest = listMyCases().filter((x) => x.caseId !== c.caseId);
  localStorage.setItem(KEY, JSON.stringify([c, ...rest].slice(0, 20)));
}

export function getMyCase(caseId: string): MyCase | undefined {
  return listMyCases().find((c) => c.caseId === caseId);
}
