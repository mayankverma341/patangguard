import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { SFNClient, SendTaskFailureCommand, SendTaskSuccessCommand, StartExecutionCommand } from "@aws-sdk/client-sfn";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import { CalculateRouteMatrixCommand, CalculateRoutesCommand, GeoRoutesClient } from "@aws-sdk/client-geo-routes";
import type { Photos, Queue, Routes, Workflow } from "./ports.js";

export class StepFunctionsWorkflow implements Workflow {
  constructor(
    private readonly stateMachineArn: string,
    private readonly sfn = new SFNClient({}),
  ) {}

  async start(caseId: string, input: Record<string, unknown>): Promise<string | null> {
    if (!this.stateMachineArn) return null;
    const out = await this.sfn.send(
      new StartExecutionCommand({
        stateMachineArn: this.stateMachineArn,
        name: `case-${caseId}`, // one execution per case; a retry with the same name is rejected
        input: JSON.stringify(input),
      }),
    );
    return out.executionArn ?? null;
  }

  async succeed(taskToken: string, output: Record<string, unknown>): Promise<void> {
    try {
      await this.sfn.send(new SendTaskSuccessCommand({ taskToken, output: JSON.stringify(output) }));
    } catch (err) {
      // The task may have timed out a moment earlier; the state machine has already moved on.
      if (!["TaskTimedOut", "TaskDoesNotExist", "InvalidToken"].includes((err as Error).name)) throw err;
    }
  }

  async fail(taskToken: string, error: string, cause: string): Promise<void> {
    try {
      await this.sfn.send(new SendTaskFailureCommand({ taskToken, error, cause }));
    } catch (err) {
      if (!["TaskTimedOut", "TaskDoesNotExist", "InvalidToken"].includes((err as Error).name)) throw err;
    }
  }
}

export class S3Photos implements Photos {
  constructor(
    private readonly bucket: string,
    private readonly s3 = new S3Client({}),
  ) {}

  async presignUpload(key: string, contentType: string, maxBytes: number) {
    return createPresignedPost(this.s3, {
      Bucket: this.bucket,
      Key: key,
      Conditions: [
        ["content-length-range", 1, maxBytes],
        ["eq", "$Content-Type", contentType],
      ],
      Fields: { "Content-Type": contentType },
      Expires: 300,
    });
  }

  async presignGet(key: string, seconds: number): Promise<string> {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: seconds });
  }

  async getBytes(key: string): Promise<Uint8Array | null> {
    try {
      const out = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return out.Body ? await out.Body.transformToByteArray() : null;
    } catch (err) {
      if ((err as Error).name === "NoSuchKey") return null;
      throw err;
    }
  }

  async putBytes(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType }));
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

export class SqsQueue implements Queue {
  constructor(
    private readonly url: string,
    private readonly sqs = new SQSClient({}),
  ) {}

  async send(body: Record<string, unknown>): Promise<void> {
    await this.sqs.send(new SendMessageCommand({ QueueUrl: this.url, MessageBody: JSON.stringify(body) }));
  }
}

/** Amazon Location Routes v2. Any failure returns null so callers fall back to straight-line distance. */
export class LocationRoutes implements Routes {
  constructor(
    private readonly enabled: boolean,
    private readonly client = new GeoRoutesClient({}),
    private readonly log: (m: string) => void = (m) => console.warn(m),
  ) {}

  private async matrix(origins: { lat: number; lng: number }[], destinations: { lat: number; lng: number }[]) {
    if (!this.enabled || origins.length === 0 || destinations.length === 0) return null;
    try {
      const out = await this.client.send(
        new CalculateRouteMatrixCommand({
          Origins: origins.map((o) => ({ Position: [o.lng, o.lat] })),
          Destinations: destinations.map((d) => ({ Position: [d.lng, d.lat] })),
          TravelMode: "Car",
          RoutingBoundary: { Unbounded: true },
          DepartureTime: new Date().toISOString(),
        }),
      );
      return out.RouteMatrix ?? null;
    } catch (err) {
      this.log(`[routes] matrix failed, using straight-line: ${(err as Error).name}`);
      return null;
    }
  }

  async travelSeconds(origins: { lat: number; lng: number }[], destination: { lat: number; lng: number }) {
    const m = await this.matrix(origins, [destination]);
    return m ? m.map((row) => row[0]?.Duration ?? null) : null;
  }

  async travelSecondsTo(origin: { lat: number; lng: number }, destinations: { lat: number; lng: number }[]) {
    const m = await this.matrix([origin], destinations);
    return m?.[0] ? m[0].map((cell) => cell.Duration ?? null) : null;
  }

  async route(origin: { lat: number; lng: number }, destination: { lat: number; lng: number }, avoid: [number, number, number, number][]) {
    if (!this.enabled) return null;
    try {
      const out = await this.client.send(
        new CalculateRoutesCommand({
          Origin: [origin.lng, origin.lat],
          Destination: [destination.lng, destination.lat],
          TravelMode: "Car",
          DepartNow: true,
          LegGeometryFormat: "Simple",
          LegAdditionalFeatures: ["Summary"],
          ...(avoid.length ? { Avoid: { Areas: avoid.map((b) => ({ Geometry: { BoundingBox: b } })) } } : {}),
        }),
      );
      const r = out.Routes?.[0];
      if (!r) return null;
      const line = (r.Legs ?? []).flatMap((l) => (l.Geometry?.LineString ?? []) as [number, number][]);
      const legs = r.Legs ?? [];
      const sum = (pick: (l: (typeof legs)[number]) => number | undefined) =>
        legs.reduce<number | null>((acc, l) => {
          const v = pick(l);
          return v === undefined || acc === null ? null : acc + v;
        }, 0);
      return {
        line,
        seconds: r.Summary?.Duration ?? sum((l) => l.VehicleLegDetails?.Summary?.Overview?.Duration),
        meters: r.Summary?.Distance ?? sum((l) => l.VehicleLegDetails?.Summary?.Overview?.Distance),
      };
    } catch (err) {
      this.log(`[routes] route failed: ${(err as Error).name}`);
      return null;
    }
  }
}
