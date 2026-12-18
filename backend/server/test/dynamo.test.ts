import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import type { UserRecord } from "../src/domain/types.js";
import { DynamoCaseStore, documentClient } from "../src/store/dynamo.js";

const ddb = mockClient(DynamoDBClient);
const doc = documentClient(new DynamoDBClient({ region: "ap-south-1" }));
const mock = mockClient(doc);
const store = new DynamoCaseStore(doc, "cases", "events").withUsersTable("users");
const v = { userId: "v1", name: "Asha", role: "volunteer", verified: true } as UserRecord;

const cancelled = (codes: string[]) =>
  new TransactionCanceledException({
    message: "cancelled",
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

beforeEach(() => {
  ddb.reset();
  mock.reset();
});

describe("DynamoCaseStore.accept", () => {
  it("writes case, volunteer and event in one transaction with the right conditions", async () => {
    mock.on(TransactWriteCommand).resolves({});
    mock.on(GetCommand).resolves({ Item: { caseId: "c1", status: "accepted", assignee: "v1" } });
    const res = await store.accept("c1", v);
    expect(res.ok).toBe(true);
    const input = mock.commandCalls(TransactWriteCommand)[0]!.args[0].input;
    const [caseUpd, userUpd, ev] = input.TransactItems!;
    expect(caseUpd!.Update!.ConditionExpression).toBe("#status IN (:offered, :none) AND contains(offeredTo, :me)");
    expect(caseUpd!.Update!.ExpressionAttributeValues![":me"]).toBe("v1");
    expect(userUpd!.Update!.TableName).toBe("users");
    expect(userUpd!.Update!.ConditionExpression).toContain("attribute_not_exists(activeCaseId)");
    expect(ev!.Put!.TableName).toBe("events");
  });

  it("maps a failed case condition to 'taken' and a failed volunteer condition to 'busy'", async () => {
    mock.on(TransactWriteCommand).rejects(cancelled(["ConditionalCheckFailed", "None", "None"]));
    expect(await store.accept("c1", v)).toEqual({ ok: false, reason: "taken" });
    mock.reset();
    mock.on(TransactWriteCommand).rejects(cancelled(["None", "ConditionalCheckFailed", "None"]));
    expect(await store.accept("c1", v)).toEqual({ ok: false, reason: "busy" });
  });
});

describe("DynamoCaseStore.transition", () => {
  it("guards on the current status and bumps the version", async () => {
    mock.on(TransactWriteCommand).resolves({});
    mock.on(GetCommand).resolves({ Item: { caseId: "c1", status: "picked_up" } });
    await store.transition("c1", ["accepted"], "picked_up", {}, { event: "picked_up", actor: "v1" }, ["taskToken"]);
    const upd = mock.commandCalls(TransactWriteCommand)[0]!.args[0].input.TransactItems![0]!.Update!;
    expect(upd.ConditionExpression).toBe("attribute_exists(caseId) AND #status IN (:from0)");
    expect(upd.UpdateExpression).toMatch(/^SET #version = #version \+ :one, /);
    expect(upd.UpdateExpression).toMatch(/REMOVE #r0$/);
    expect(upd.ExpressionAttributeValues![":from0"]).toBe("accepted");
  });

  it("returns null when another request changed the case first", async () => {
    mock.on(TransactWriteCommand).rejects(cancelled(["ConditionalCheckFailed", "None"]));
    expect(await store.transition("c1", ["accepted"], "picked_up", {}, { event: "x", actor: "y" })).toBeNull();
  });
});
