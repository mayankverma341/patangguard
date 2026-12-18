import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from "@aws-sdk/client-sqs";

/**
 * Long-polls an SQS queue and runs the handler for each message. A message is deleted only after the handler
 * succeeds; failures become visible again and go to the DLQ after maxReceiveCount.
 */
export async function pollQueue(
  queueUrl: string,
  handler: (body: unknown) => Promise<void>,
  opts: { sqs?: SQSClient; signal?: AbortSignal; log?: (m: string) => void } = {},
): Promise<void> {
  const sqs = opts.sqs ?? new SQSClient({});
  const log = opts.log ?? ((m) => console.info(m));
  while (!opts.signal?.aborted) {
    let messages;
    try {
      const out = await sqs.send(
        new ReceiveMessageCommand({ QueueUrl: queueUrl, MaxNumberOfMessages: 10, WaitTimeSeconds: 20 }),
        { abortSignal: opts.signal },
      );
      messages = out.Messages ?? [];
    } catch (err) {
      if (opts.signal?.aborted) break;
      log(`[poller] receive failed: ${(err as Error).name}; retrying in 5 s`);
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    await Promise.all(
      messages.map(async (m) => {
        try {
          await handler(JSON.parse(m.Body ?? "{}"));
          await sqs.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: m.ReceiptHandle }));
        } catch (err) {
          log(`[poller] message ${m.MessageId} failed: ${(err as Error).message}`);
        }
      }),
    );
  }
}
