import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { CaseEvent, CaseRecord, CaseStatus, HazardRecord, HazardStatus, UserRecord } from "../domain/types.js";
import type { AcceptResult, CaseStore, HazardStore, ShortLinkStore, UserStore } from "./types.js";

export function documentClient(client = new DynamoDBClient({})): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
}

const now = () => new Date().toISOString();
const eventSk = (event: string) => `${now()}#${event}`;

/** Builds `SET a = :a, b = :b` / `REMOVE c` with placeholder names, skipping undefined values. */
function updateParts(patch: Record<string, unknown>, remove: string[] = []) {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const sets: string[] = [];
  let i = 0;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const n = `#f${i}`;
    const val = `:v${i}`;
    names[n] = k;
    values[val] = v;
    sets.push(`${n} = ${val}`);
    i++;
  }
  const removes = remove.map((k, j) => {
    names[`#r${j}`] = k;
    return `#r${j}`;
  });
  const expr = [sets.length ? `SET ${sets.join(", ")}` : "", removes.length ? `REMOVE ${removes.join(", ")}` : ""]
    .filter(Boolean)
    .join(" ");
  return { expr, names, values };
}

function statusIn(from: CaseStatus[], names: Record<string, string>, values: Record<string, unknown>): string {
  names["#status"] = "status";
  const keys = from.map((s, i) => {
    values[`:from${i}`] = s;
    return `:from${i}`;
  });
  return `#status IN (${keys.join(", ")})`;
}

export class DynamoCaseStore implements CaseStore {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly table: string,
    private readonly eventsTable: string,
  ) {}

  async create(c: CaseRecord, event: Omit<CaseEvent, "caseId" | "sk">): Promise<void> {
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: this.table, Item: c, ConditionExpression: "attribute_not_exists(caseId)" } },
          { Put: { TableName: this.eventsTable, Item: { ...event, caseId: c.caseId, sk: eventSk(event.event) } } },
        ],
      }),
    );
  }

  async get(caseId: string): Promise<CaseRecord | null> {
    const out = await this.db.send(new GetCommand({ TableName: this.table, Key: { caseId }, ConsistentRead: true }));
    return (out.Item as CaseRecord | undefined) ?? null;
  }

  async transition(
    caseId: string,
    from: CaseStatus[],
    to: CaseStatus,
    patch: Partial<CaseRecord>,
    event: Omit<CaseEvent, "caseId" | "sk">,
    remove: (keyof CaseRecord)[] = [],
  ): Promise<CaseRecord | null> {
    const { expr, names, values } = updateParts({ ...patch, status: to, updatedAt: now() }, remove as string[]);
    const cond = statusIn(from, names, values);
    names["#version"] = "version";
    values[":one"] = 1;
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.table,
                Key: { caseId },
                UpdateExpression: expr.replace(/^SET /, "SET #version = #version + :one, "),
                ConditionExpression: `attribute_exists(caseId) AND ${cond}`,
                ExpressionAttributeNames: names,
                ExpressionAttributeValues: values,
              },
            },
            {
              Put: {
                TableName: this.eventsTable,
                Item: { ...event, caseId, sk: eventSk(event.event), from: event.from, to },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (err instanceof TransactionCanceledException) return null;
      throw err;
    }
    return this.get(caseId);
  }

  async patch(
    caseId: string,
    patch: Partial<CaseRecord>,
    onlyIn?: CaseStatus[],
    remove: (keyof CaseRecord)[] = [],
  ): Promise<CaseRecord | null> {
    const { expr, names, values } = updateParts({ ...patch, updatedAt: now() }, remove as string[]);
    const cond = onlyIn ? `attribute_exists(caseId) AND ${statusIn(onlyIn, names, values)}` : "attribute_exists(caseId)";
    try {
      const out = await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { caseId },
          UpdateExpression: expr,
          ConditionExpression: cond,
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: "ALL_NEW",
        }),
      );
      return out.Attributes as CaseRecord;
    } catch (err) {
      if ((err as Error).name === "ConditionalCheckFailedException") return null;
      throw err;
    }
  }

  async accept(caseId: string, v: UserRecord): Promise<AcceptResult> {
    const at = now();
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.table,
                Key: { caseId },
                UpdateExpression:
                  "SET #status = :accepted, assignee = :me, assigneeName = :name, updatedAt = :at, #version = #version + :one",
                ConditionExpression: "#status IN (:offered, :none) AND contains(offeredTo, :me)",
                ExpressionAttributeNames: { "#status": "status", "#version": "version" },
                ExpressionAttributeValues: {
                  ":accepted": "accepted",
                  ":offered": "offered",
                  ":none": "no_volunteer",
                  ":me": v.userId,
                  ":name": v.name ?? "Volunteer",
                  ":at": at,
                  ":one": 1,
                },
              },
            },
            {
              Update: {
                TableName: this.usersTable(),
                Key: { userId: v.userId },
                UpdateExpression: "SET activeCaseId = :case, updatedAt = :at",
                ConditionExpression: "attribute_exists(userId) AND attribute_not_exists(activeCaseId)",
                ExpressionAttributeValues: { ":case": caseId, ":at": at },
              },
            },
            {
              Put: {
                TableName: this.eventsTable,
                Item: { caseId, sk: `${at}#accepted`, event: "accepted", actor: v.userId, to: "accepted" },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (err instanceof TransactionCanceledException) {
        const [caseReason, userReason] = err.CancellationReasons ?? [];
        if (caseReason?.Code === "ConditionalCheckFailed") return { ok: false, reason: "taken" };
        if (userReason?.Code === "ConditionalCheckFailed") return { ok: false, reason: "busy" };
        return { ok: false, reason: "taken" };
      }
      throw err;
    }
    const c = await this.get(caseId);
    return c ? { ok: true, case: c } : { ok: false, reason: "taken" };
  }

  private users = "";
  /** The accept transaction touches the users table too. */
  withUsersTable(name: string): this {
    this.users = name;
    return this;
  }
  private usersTable(): string {
    if (!this.users) throw new Error("DynamoCaseStore needs withUsersTable() for accept()");
    return this.users;
  }

  async listByCentre(centreId: string, limit = 50): Promise<CaseRecord[]> {
    const out = await this.db.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: "ByCentre",
        KeyConditionExpression: "centreId = :c",
        ExpressionAttributeValues: { ":c": centreId },
        ScanIndexForward: false,
        Limit: limit,
      }),
    );
    return (out.Items as CaseRecord[]) ?? [];
  }

  async events(caseId: string): Promise<CaseEvent[]> {
    const out = await this.db.send(
      new QueryCommand({
        TableName: this.eventsTable,
        KeyConditionExpression: "caseId = :c",
        ExpressionAttributeValues: { ":c": caseId },
      }),
    );
    return (out.Items as CaseEvent[]) ?? [];
  }
}

export class DynamoUserStore implements UserStore {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly table: string,
  ) {}

  async get(userId: string): Promise<UserRecord | null> {
    const out = await this.db.send(new GetCommand({ TableName: this.table, Key: { userId } }));
    return (out.Item as UserRecord | undefined) ?? null;
  }

  async put(u: UserRecord): Promise<void> {
    await this.db.send(new PutCommand({ TableName: this.table, Item: u }));
  }

  async setDuty(
    userId: string,
    duty: { onDuty: true; lat: number; lng: number; cell: string } | { onDuty: false },
  ): Promise<void> {
    const at = now();
    if (duty.onDuty) {
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { userId },
          UpdateExpression: "SET onDuty = :t, dutyCell = :cell, lat = :lat, lng = :lng, lastSeen = :at, updatedAt = :at",
          ConditionExpression: "attribute_exists(userId)",
          ExpressionAttributeValues: { ":t": true, ":cell": duty.cell, ":lat": duty.lat, ":lng": duty.lng, ":at": at },
        }),
      );
    } else {
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { userId },
          UpdateExpression: "SET onDuty = :f, updatedAt = :at REMOVE dutyCell",
          ConditionExpression: "attribute_exists(userId)",
          ExpressionAttributeValues: { ":f": false, ":at": at },
        }),
      );
    }
  }

  async addFcmToken(userId: string, token: string): Promise<void> {
    const u = await this.get(userId);
    if (!u) return;
    const tokens = [token, ...(u.fcmTokens ?? []).filter((t) => t !== token)].slice(0, 5); // newest 5 devices
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { userId },
        UpdateExpression: "SET fcmTokens = :t, updatedAt = :at",
        ExpressionAttributeValues: { ":t": tokens, ":at": now() },
      }),
    );
  }

  async removeFcmTokens(userId: string, tokens: string[]): Promise<void> {
    const u = await this.get(userId);
    if (!u?.fcmTokens) return;
    const keep = u.fcmTokens.filter((t) => !tokens.includes(t));
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { userId },
        UpdateExpression: "SET fcmTokens = :t",
        ExpressionAttributeValues: { ":t": keep },
      }),
    );
  }

  async onDutyInCells(cells: string[]): Promise<UserRecord[]> {
    const results = await Promise.all(
      cells.map((cell) =>
        this.db.send(
          new QueryCommand({
            TableName: this.table,
            IndexName: "OnDuty",
            KeyConditionExpression: "dutyCell = :c",
            ExpressionAttributeValues: { ":c": cell },
          }),
        ),
      ),
    );
    return results.flatMap((r) => (r.Items as UserRecord[]) ?? []);
  }

  async listPending(): Promise<UserRecord[]> {
    // Small table during the season; a scan is fine for the admin screen.
    const out = await this.db.send(
      new ScanCommand({
        TableName: this.table,
        FilterExpression: "attribute_exists(requestedRole) AND verified = :f",
        ExpressionAttributeValues: { ":f": false },
      }),
    );
    return (out.Items as UserRecord[]) ?? [];
  }

  async verify(userId: string, role: UserRecord["role"], isVet: boolean): Promise<UserRecord | null> {
    try {
      const out = await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { userId },
          UpdateExpression: "SET #role = :role, verified = :t, isVet = :vet, updatedAt = :at REMOVE requestedRole",
          ConditionExpression: "attribute_exists(userId)",
          ExpressionAttributeNames: { "#role": "role" },
          ExpressionAttributeValues: { ":role": role, ":t": true, ":vet": isVet, ":at": now() },
          ReturnValues: "ALL_NEW",
        }),
      );
      return out.Attributes as UserRecord;
    } catch (err) {
      if ((err as Error).name === "ConditionalCheckFailedException") return null;
      throw err;
    }
  }

  async clearActiveCase(userId: string, caseId: string): Promise<void> {
    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { userId },
          UpdateExpression: "REMOVE activeCaseId",
          ConditionExpression: "activeCaseId = :c",
          ExpressionAttributeValues: { ":c": caseId },
        }),
      );
    } catch (err) {
      if ((err as Error).name !== "ConditionalCheckFailedException") throw err;
    }
  }
}

export class DynamoShortLinkStore implements ShortLinkStore {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly table: string,
  ) {}

  async create(shortId: string, s3Key: string, ttlSeconds: number): Promise<void> {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: { shortId, s3Key, expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds },
        ConditionExpression: "attribute_not_exists(shortId)",
      }),
    );
  }

  async get(shortId: string): Promise<{ s3Key: string } | null> {
    const out = await this.db.send(new GetCommand({ TableName: this.table, Key: { shortId } }));
    const item = out.Item as { s3Key: string; expiresAt: number } | undefined;
    // TTL deletion can lag by hours; treat expired items as gone.
    if (!item || item.expiresAt < Date.now() / 1000) return null;
    return { s3Key: item.s3Key };
  }
}

export class DynamoHazardStore implements HazardStore {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly table: string,
  ) {}

  async create(h: HazardRecord): Promise<void> {
    await this.db.send(new PutCommand({ TableName: this.table, Item: h, ConditionExpression: "attribute_not_exists(hazardId)" }));
  }

  async get(hazardId: string): Promise<HazardRecord | null> {
    const out = await this.db.send(new GetCommand({ TableName: this.table, Key: { hazardId }, ConsistentRead: true }));
    return (out.Item as HazardRecord | undefined) ?? null;
  }

  async inCells(cells: string[]): Promise<HazardRecord[]> {
    const results = await Promise.all(
      cells.map((cell) =>
        this.db.send(
          new QueryCommand({
            TableName: this.table,
            IndexName: "ByCell",
            KeyConditionExpression: "cell = :c",
            ExpressionAttributeValues: { ":c": cell },
          }),
        ),
      ),
    );
    return results.flatMap((r) => (r.Items as HazardRecord[]) ?? []);
  }

  async update(hazardId: string, patch: Partial<HazardRecord>, onlyIn: HazardStatus[], remove: (keyof HazardRecord)[] = []) {
    const { expr, names, values } = updateParts(patch, remove as string[]);
    names["#status"] = "status";
    const keys = onlyIn.map((st, i) => {
      values[`:in${i}`] = st;
      return `:in${i}`;
    });
    try {
      const out = await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { hazardId },
          UpdateExpression: expr,
          ConditionExpression: `attribute_exists(hazardId) AND #status IN (${keys.join(", ")})`,
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: "ALL_NEW",
        }),
      );
      return out.Attributes as HazardRecord;
    } catch (err) {
      if ((err as Error).name === "ConditionalCheckFailedException") return null;
      throw err;
    }
  }

  async withStatus(status: HazardStatus): Promise<HazardRecord[]> {
    const out = await this.db.send(
      new ScanCommand({
        TableName: this.table,
        FilterExpression: "#s = :s",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: { ":s": status },
      }),
    );
    return (out.Items as HazardRecord[]) ?? [];
  }
}
