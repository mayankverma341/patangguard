/** Outside systems the case logic talks to. AWS/Firebase implementations live next to this file; tests use fakes. */

export interface Workflow {
  /** Starts the case state machine. Returns the execution ARN, or null when no state machine is configured. */
  start(caseId: string, input: Record<string, unknown>): Promise<string | null>;
  succeed(taskToken: string, output: Record<string, unknown>): Promise<void>;
  fail(taskToken: string, error: string, cause: string): Promise<void>;
}

export interface Photos {
  presignUpload(key: string, contentType: string, maxBytes: number): Promise<{ url: string; fields: Record<string, string> }>;
  presignGet(key: string, seconds: number): Promise<string>;
  getBytes(key: string): Promise<Uint8Array | null>;
  putBytes(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Face boxes as fractions of the image (0–1), like Rekognition's BoundingBox. */
export interface FaceBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FaceDetector {
  detect(jpeg: Uint8Array): Promise<FaceBox[]>;
}

export interface PushMessage {
  title: string;
  body: string;
  /** App path opened when the notification is tapped, e.g. /cases/abc. */
  link: string;
  data?: Record<string, string>;
}

export interface Push {
  /** Sends to every token; returns the tokens FCM says are dead so the caller can remove them. */
  send(tokens: string[], msg: PushMessage): Promise<{ sent: number; deadTokens: string[] }>;
}

export interface Routes {
  /** Driving seconds from each origin to the destination, or null if routing is unavailable. */
  travelSeconds(origins: { lat: number; lng: number }[], destination: { lat: number; lng: number }): Promise<(number | null)[] | null>;
  /** Driving seconds from the origin to each destination. */
  travelSecondsTo(origin: { lat: number; lng: number }, destinations: { lat: number; lng: number }[]): Promise<(number | null)[] | null>;
  /** A driving route that avoids the given boxes ([minLng, minLat, maxLng, maxLat]), or null if routing is unavailable. */
  route(
    origin: { lat: number; lng: number },
    destination: { lat: number; lng: number },
    avoid: [number, number, number, number][],
  ): Promise<{ line: [number, number][]; seconds: number | null; meters: number | null } | null>;
}

export interface Queue {
  send(body: Record<string, unknown>): Promise<void>;
}
