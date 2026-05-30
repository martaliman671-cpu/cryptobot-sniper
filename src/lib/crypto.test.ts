import test from "node:test";
import assert from "node:assert/strict";
import { decryptToken, encryptToken, maskToken } from "@/lib/crypto";

test("encryptToken/decryptToken roundtrip", async () => {
  process.env.TOKEN_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const token = "sample-access-token-1234567890";
  const encrypted = await encryptToken(token);
  assert.notEqual(encrypted, token);
  const decrypted = await decryptToken(encrypted);
  assert.equal(decrypted, token);
});

test("maskToken keeps token hidden", () => {
  assert.equal(maskToken(null), "xxxx_xxxx_xxxx");
  assert.equal(maskToken("short"), "xxxx_xxxx_xxxx");
  const masked = maskToken("abcdefghijklmnopqrstuvwxyz1234567890");
  assert.match(masked, /^.{12}\.\.\..{8}$/);
});
