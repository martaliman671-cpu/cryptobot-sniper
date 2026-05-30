/**
 * AES-256-GCM encryption for access tokens.
 * Key must be 32 bytes (64 hex chars). Set TOKEN_ENCRYPTION_KEY in env.
 */

import { webcrypto } from "node:crypto";

const ALG = "AES-GCM";
const KEY_LEN = 256;
const IV_LEN = 12;
const TAG_LEN = 128;

function getWebCrypto() {
  return globalThis.crypto ?? webcrypto;
}

async function getKey(): Promise<CryptoKey> {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw || raw.length < 64) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be 64 hex characters");
  }
  const hex = raw.slice(0, 64).replace(/[^0-9a-fA-F]/g, "");
  if (hex.length !== 64) throw new Error("TOKEN_ENCRYPTION_KEY must be 64 hex characters");
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return getWebCrypto().subtle.importKey("raw", bytes, { name: ALG, length: KEY_LEN }, false, ["encrypt", "decrypt"]);
}

let keyPromise: Promise<CryptoKey> | null = null;

function key(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = getKey().catch((error) => {
      keyPromise = null;
      throw error;
    });
  }
  return keyPromise;
}

export async function encryptToken(plain: string): Promise<string> {
  const k = await key();
  const iv = getWebCrypto().getRandomValues(new Uint8Array(IV_LEN));
  const encoded = new TextEncoder().encode(plain);
  const cipher = await getWebCrypto().subtle.encrypt(
    { name: ALG, iv, tagLength: TAG_LEN },
    k,
    encoded
  );
  const combined = new Uint8Array(iv.length + cipher.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipher), iv.length);
  return Buffer.from(combined).toString("base64url");
}

export async function decryptToken(encrypted: string): Promise<string> {
  const k = await key();
  const combined = Buffer.from(encrypted, "base64url");
  const iv = combined.subarray(0, IV_LEN);
  const cipher = combined.subarray(IV_LEN);
  const dec = await getWebCrypto().subtle.decrypt(
    { name: ALG, iv, tagLength: TAG_LEN },
    k,
    cipher
  );
  return new TextDecoder().decode(dec);
}

/** Mask for UI: show first and last segments only */
export function maskToken(value: string | null): string {
  if (!value || value.length < 20) return "xxxx_xxxx_xxxx";
  const head = value.slice(0, 12);
  const tail = value.slice(-8);
  return `${head}...${tail}`;
}
