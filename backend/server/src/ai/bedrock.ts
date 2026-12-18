import { BedrockRuntimeClient, ConverseCommand, type ContentBlock } from "@aws-sdk/client-bedrock-runtime";
import { AiUnavailableError, type ImageInput, type JsonModel } from "./types.js";

const FORMAT = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" } as const;

/** Amazon Bedrock Converse API (Nova Lite by default). Kept ready for when the account is unblocked. */
export class BedrockModel implements JsonModel {
  readonly provider = "bedrock" as const;

  constructor(
    private readonly modelId: string,
    private readonly client: Pick<BedrockRuntimeClient, "send"> = new BedrockRuntimeClient({}),
  ) {}

  async generateJson(prompt: string, images: ImageInput[]): Promise<string> {
    const content: ContentBlock[] = [
      { text: prompt },
      ...images.map((img) => ({ image: { format: FORMAT[img.mimeType], source: { bytes: img.bytes } } })),
    ];
    try {
      const out = await this.client.send(
        new ConverseCommand({
          modelId: this.modelId,
          messages: [{ role: "user", content }],
          inferenceConfig: { temperature: 0, maxTokens: 2000 },
        }),
      );
      const text = out.output?.message?.content?.map((c) => c.text ?? "").join("") ?? "";
      if (!text) throw new AiUnavailableError("Bedrock returned no text");
      return text;
    } catch (err) {
      if (err instanceof AiUnavailableError) throw err;
      throw new AiUnavailableError(`Bedrock call failed: ${(err as Error).name}`, err);
    }
  }
}
