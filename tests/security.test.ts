import test from "node:test";
import assert from "node:assert/strict";
import { createSession, credentialProblems, validCredentials, verifySession, SESSION_SECONDS } from "../src/lib/session";
import { withIsoDates } from "../src/lib/format";
import { allowLoginAttempt, clearLoginAttempts } from "../src/lib/login-limit";
import { brochureFields, validateCollectionName, validateImageBuffer, validatePdf, validateSettings, MAX_IMAGE_SIZE, MAX_PDF_SIZE } from "../src/lib/validation";
process.env.ADMIN_USERNAME = "test-admin";
process.env.ADMIN_PASSWORD = "test-only-password-strong";
process.env.SESSION_SECRET = "test-only-secret-32-characters-minimum";
test("signed sessions reject tampering, wrong users and expired tokens", () => {
  const now = 1_000_000;
  const token = createSession("test-admin", now);
  assert.equal(verifySession(token, now), true);
  assert.equal(verifySession(`${token.slice(0, -2)}xx`, now), false);
  assert.equal(verifySession(createSession("other-admin", now), now), false);
  assert.equal(verifySession(token, now + SESSION_SECONDS * 1000), false);
  assert.equal(verifySession(`${token}.extra`, now), false);
  assert.equal(verifySession(undefined, now), false);
});
test("credentials require the correct username and password", () => {
  assert.equal(validCredentials("test-admin", "test-only-password-strong"), true);
  assert.equal(validCredentials("test-admin", "incorrect-password"), false);
  assert.equal(validCredentials("other-admin", "test-only-password-strong"), false);
});
test("configuration problems name the variable without exposing its value", () => {
  const { ADMIN_PASSWORD, SESSION_SECRET } = process.env;
  assert.deepEqual(credentialProblems(), []);
  try {
    process.env.ADMIN_PASSWORD = "short-pass1";
    delete process.env.SESSION_SECRET;
    assert.deepEqual(credentialProblems(), ["ADMIN_PASSWORD is shorter than 12 characters", "SESSION_SECRET is missing or empty"]);
  } finally {
    process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
    process.env.SESSION_SECRET = SESSION_SECRET;
  }
});
test("sign-in attempts stay limited when the shared database is unavailable", async () => {
  const offline = async () => { throw new Error("offline"); };
  const now = 5_000_000;
  for (let i = 0; i < 5; i++) assert.equal(await allowLoginAttempt("192.0.2.1", now, offline), true);
  assert.equal(await allowLoginAttempt("192.0.2.1", now, offline), false);
  assert.equal(await allowLoginAttempt("192.0.2.2", now, offline), true);
  assert.equal(await allowLoginAttempt("192.0.2.1", now + 15 * 60 * 1000, offline), true);
  await clearLoginAttempts("192.0.2.1", offline);
});
test("changing the admin password invalidates existing sessions", () => {
  const token = createSession("test-admin");
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "different-test-password-strong";
  assert.equal(verifySession(token), false);
  process.env.ADMIN_PASSWORD = previous;
});
test("uploads reject disguised, incomplete and oversized PDFs", () => {
  const pdf = Buffer.from("%PDF-1.4\nfixture\n%%EOF");
  const paddedPdf = Buffer.concat([Buffer.from("\n  "), pdf, Buffer.alloc(4096, 0x20)]);
  assert.doesNotThrow(() => validatePdf(pdf, "collection.PDF"));
  assert.doesNotThrow(() => validatePdf(paddedPdf, "padded.pdf"));
  assert.throws(() => validatePdf(Buffer.from("<html>hello</html>"), "file.pdf"));
  assert.throws(() => validatePdf(pdf, "file.html"));
  assert.throws(() => validatePdf(Buffer.from("%PDF-1.4\nmissing end"), "file.pdf"));
  assert.throws(() => validatePdf(Buffer.alloc(MAX_PDF_SIZE + 1), "file.pdf"));
});
test("brochures enforce valid categories, lengths and publication status", () => {
  assert.deepEqual(brochureFields({ title: " Living ", category: "Living", published: false }), { title: "Living", category: "Living", description: "", published: false });
  assert.deepEqual(brochureFields({ title: " Custom ", category: "Lighting" }, ["Living", "Lighting"]), { title: "Custom", category: "Lighting", description: "", published: true });
  assert.throws(() => brochureFields({ title: "", category: "Living" }));
  assert.throws(() => brochureFields({ title: "New", category: "Invalid" }));
  assert.throws(() => brochureFields({ title: "New", category: "Living", published: "false" }));
});
test("collections validate names and image files", () => {
  assert.equal(validateCollectionName("  Living   Room  "), "Living Room");
  assert.throws(() => validateCollectionName(""));
  assert.throws(() => validateCollectionName("a".repeat(61)));
  const png = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  assert.deepEqual(validateImageBuffer(png, "cover.PNG"), { ext: "png", contentType: "image/png" });
  const jpeg = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]);
  assert.deepEqual(validateImageBuffer(jpeg, "cover.jpg"), { ext: "jpg", contentType: "image/jpeg" });
  assert.throws(() => validateImageBuffer(Buffer.from("not-an-image"), "cover.png"));
  assert.throws(() => validateImageBuffer(png, "cover.svg"));
  assert.throws(() => validateImageBuffer(Buffer.alloc(MAX_IMAGE_SIZE + 1), "cover.png"));
});
test("social settings block scripts, wrong hosts, credentials and malformed phone numbers", () => {
  const settings = { instagram: "https://www.instagram.com/example", facebook: "https://facebook.com/example", whatsapp: "+91 98765 43210", phone: "+91 98765 43210" };
  assert.equal(validateSettings(settings).instagram, settings.instagram);
  assert.throws(() => validateSettings({ ...settings, instagram: "javascript:alert(1)" }));
  assert.throws(() => validateSettings({ ...settings, facebook: "https://facebook.com.evil.test/example" }));
  assert.throws(() => validateSettings({ ...settings, instagram: "https://user:password@instagram.com/example" }));
  assert.throws(() => validateSettings({ ...settings, phone: "abcdefg" }));
  assert.throws(() => validateSettings({ ...settings, phone: "-------" }));
});
test("database timestamps become sortable ISO strings", () => {
  const rows = withIsoDates<{ id: string; createdAt: string }>([
    { id: "old", createdAt: new Date("2026-01-01T00:00:00Z") },
    { id: "new", createdAt: "2027-01-01T00:00:00.000Z" },
  ]);
  assert.equal(rows[0].createdAt, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(row => row.id), ["new", "old"]);
});
