import test from "node:test";
import assert from "node:assert/strict";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createR2Client, createR2Storage, readR2Config, StorageConfigurationError } from "../src/lib/r2";

const config = { accountId: "0123456789abcdef0123456789abcdef", bucket: "dravo-brochures", accessKeyId: "test-access-key", secretAccessKey: "test-secret-key" };

test("R2 requires complete, valid server credentials", () => {
  assert.deepEqual(readR2Config({ R2_ACCOUNT_ID: config.accountId, R2_BUCKET: config.bucket, R2_ACCESS_KEY_ID: config.accessKeyId, R2_SECRET_ACCESS_KEY: config.secretAccessKey }), config);
  assert.throws(() => readR2Config({}), StorageConfigurationError);
  assert.throws(() => readR2Config({ R2_ACCOUNT_ID: "evil.example", R2_BUCKET: config.bucket, R2_ACCESS_KEY_ID: config.accessKeyId, R2_SECRET_ACCESS_KEY: config.secretAccessKey }), StorageConfigurationError);
});

test("R2 upload, temporary preview, stream download and delete use the private bucket", async () => {
  const commands: unknown[] = [];
  const client = createR2Client(config);
  const bytes = Buffer.from("%PDF-1.4\n%%EOF");
  const send = async (command: unknown) => {
    commands.push(command);
    if (command instanceof HeadObjectCommand) return { ContentLength: bytes.length, ContentType: "application/pdf" };
    if (command instanceof GetObjectCommand) {
      return {
        ContentLength: bytes.length,
        Body: {
          transformToWebStream: () => new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }),
          transformToByteArray: async () => new Uint8Array(bytes),
        },
      };
    }
    return {};
  };
  Object.assign(client, { send: send as typeof client.send });
  const storage = createR2Storage(config, client);
  await storage.put("test.pdf", bytes);
  assert.ok(commands[0] instanceof PutObjectCommand);
  assert.equal((commands[0] as PutObjectCommand).input.Bucket, config.bucket);
  assert.equal((commands[0] as PutObjectCommand).input.Key, "test.pdf");
  assert.equal((commands[0] as PutObjectCommand).input.ContentType, "application/pdf");
  const upload = new URL(await storage.uploadUrl("test.pdf"));
  assert.equal(upload.searchParams.get("X-Amz-SignedHeaders"), "host", "browser uploads must not require extra signed headers");
  const url = new URL(await storage.previewUrl("test.pdf"));
  assert.equal(url.hostname, `${config.bucket}.${config.accountId}.r2.cloudflarestorage.com`);
  assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
  assert.ok(url.searchParams.has("X-Amz-Signature"));
  const uploadUrl = new URL(await storage.uploadUrl("test.pdf"));
  assert.equal(uploadUrl.hostname, `${config.bucket}.${config.accountId}.r2.cloudflarestorage.com`);
  assert.equal(uploadUrl.searchParams.get("X-Amz-Expires"), "300");
  assert.ok(uploadUrl.searchParams.has("X-Amz-Signature"));
  const head = await storage.head("test.pdf");
  assert.equal(head.size, bytes.length);
  const range = await storage.readRange("test.pdf", 0, bytes.length - 1);
  assert.equal(Buffer.from(range).toString(), bytes.toString());
  const result = await storage.get("test.pdf");
  assert.ok(result.size === bytes.length);
  assert.equal(Buffer.from(await new Response(result.body).arrayBuffer()).toString(), bytes.toString());
  await storage.delete("test.pdf");
  assert.ok(commands[commands.length - 1] instanceof DeleteObjectCommand);
  assert.equal((commands[commands.length - 1] as DeleteObjectCommand).input.Key, "test.pdf");
});
