import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

const cache = new Map<string, Promise<string>>();

/** Reads a plain-string secret once per process. Never log the result. */
export function getSecretString(
  secretId: string,
  client: Pick<SecretsManagerClient, "send"> = new SecretsManagerClient({}),
): Promise<string> {
  let p = cache.get(secretId);
  if (!p) {
    p = client.send(new GetSecretValueCommand({ SecretId: secretId })).then((out) => {
      const value = out.SecretString?.trim();
      if (!value) throw new Error(`Secret ${secretId} has no string value`);
      return value;
    });
    p.catch(() => cache.delete(secretId));
    cache.set(secretId, p);
  }
  return p;
}
