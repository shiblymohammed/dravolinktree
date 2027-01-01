import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export class StorageConfigurationError extends Error {
  constructor(message: string) { super(message); this.name = "StorageConfigurationError"; }
}

export type R2Config = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };

export function readR2Config(env: Record<string, string | undefined> = process.env): R2Config {
  const accountId = env.R2_ACCOUNT_ID?.trim() || "";
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim() || "";
  const bucket = env.R2_BUCKET?.trim() || "";
  const missing = [
    ["R2_ACCOUNT_ID", accountId], ["R2_ACCESS_KEY_ID", accessKeyId],
    ["R2_SECRET_ACCESS_KEY", secretAccessKey], ["R2_BUCKET", bucket],
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new StorageConfigurationError(`Cloudflare R2 is selected but ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing.`);
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new StorageConfigurationError("R2_ACCOUNT_ID must be the 32-character Cloudflare account ID.");
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new StorageConfigurationError("R2_BUCKET must be a valid lowercase bucket name.");
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

export function createR2Client(config: R2Config) {
  return new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
}

export function createR2Storage(config: R2Config, client = createR2Client(config)) {
  const bucket = config.bucket;
  return {
    async put(filename: string, bytes: Uint8Array, contentType = "application/pdf", contentDisposition = "inline; filename=dravohome-brochure.pdf") {
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: filename, Body: bytes, ContentType: contentType,
        ContentDisposition: contentDisposition, CacheControl: "public, max-age=31536000",
      }));
    },
    async previewUrl(filename: string) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: filename }), { expiresIn: 300 });
    },
    async uploadUrl(filename: string, contentType = "application/pdf", expiresIn = 300) {
      return getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: filename,
          // Only ContentType: other headers become part of the signature, and R2 rejects
          // the browser's upload unless it sends them too.
          ContentType: contentType,
        }),
        { expiresIn }
      );
    },
    async head(filename: string) {
      const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: filename }));
      return { size: result.ContentLength ?? 0, contentType: result.ContentType };
    },
    async readRange(filename: string, start: number, end: number) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: filename, Range: `bytes=${start}-${end}` }));
      if (!result.Body) throw new Error("Cloudflare R2 returned an empty brochure response.");
      return new Uint8Array(await result.Body.transformToByteArray());
    },
    async get(filename: string) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: filename }));
      if (!result.Body) throw new Error("Cloudflare R2 returned an empty brochure response.");
      return { body: result.Body.transformToWebStream(), size: result.ContentLength };
    },
    async delete(filename: string) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: filename }));
    },
  };
}
