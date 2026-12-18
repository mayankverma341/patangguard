import { DetectFacesCommand, RekognitionClient } from "@aws-sdk/client-rekognition";
import type { FaceBox, FaceDetector } from "./ports.js";

/** Amazon Rekognition DetectFaces on image bytes (no S3 access needed). */
export class RekognitionFaces implements FaceDetector {
  constructor(private readonly client = new RekognitionClient({})) {}

  async detect(jpeg: Uint8Array): Promise<FaceBox[]> {
    const out = await this.client.send(new DetectFacesCommand({ Image: { Bytes: jpeg }, Attributes: ["DEFAULT"] }));
    return (out.FaceDetails ?? []).flatMap((f) => {
      const b = f.BoundingBox;
      return b?.Left !== undefined && b.Top !== undefined && b.Width && b.Height
        ? [{ left: b.Left, top: b.Top, width: b.Width, height: b.Height }]
        : [];
    });
  }
}
