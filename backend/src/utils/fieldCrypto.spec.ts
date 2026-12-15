import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import {
  blindIndex,
  decryptField,
  encryptField,
  validateFieldCryptoKeys,
} from "./fieldCrypto";

describe("field crypto", () => {
  const originalEncryptionKey = process.env.DATA_ENCRYPTION_KEY;
  const originalBlindIndexKey = process.env.BLIND_INDEX_KEY;

  beforeEach(() => {
    process.env.DATA_ENCRYPTION_KEY = "11".repeat(32);
    process.env.BLIND_INDEX_KEY = "22".repeat(32);
  });

  afterAll(() => {
    if (originalEncryptionKey === undefined) {
      delete process.env.DATA_ENCRYPTION_KEY;
    } else {
      process.env.DATA_ENCRYPTION_KEY = originalEncryptionKey;
    }
    if (originalBlindIndexKey === undefined) {
      delete process.env.BLIND_INDEX_KEY;
    } else {
      process.env.BLIND_INDEX_KEY = originalBlindIndexKey;
    }
  });

  it("round-trips values using the versioned AES-256-GCM format", () => {
    const encrypted = encryptField("person@example.com");

    expect(encrypted).toMatch(/^v1:[^:]+:[^:]+:[^:]*$/);
    expect(decryptField(encrypted)).toBe("person@example.com");
  });

  it("uses a fresh IV for each encryption", () => {
    const first = encryptField("same value");
    const second = encryptField("same value");

    expect(first?.split(":")[1]).not.toBe(second?.split(":")[1]);
  });

  it("rejects modified ciphertext and a wrong decryption key", () => {
    const encrypted = encryptField("person@example.com");
    if (encrypted === null) throw new Error("Expected an encrypted value.");

    const parts = encrypted.split(":");
    const ciphertext = Buffer.from(parts[3], "base64");
    ciphertext[0] ^= 1;
    parts[3] = ciphertext.toString("base64");
    expect(() => decryptField(parts.join(":"))).toThrow();

    const encryptedWithOriginalKey = encryptField("person@example.com");
    process.env.DATA_ENCRYPTION_KEY = "33".repeat(32);
    expect(() => decryptField(encryptedWithOriginalKey)).toThrow();
  });

  it("returns the same blind index for the same input", () => {
    expect(blindIndex("person@example.com")).toBe(
      blindIndex("person@example.com"),
    );
  });

  it("requires both startup keys to be 64 hexadecimal characters", () => {
    validateFieldCryptoKeys();

    process.env.BLIND_INDEX_KEY = "not-a-key";
    expect(() => validateFieldCryptoKeys()).toThrow(
      "BLIND_INDEX_KEY must be set to exactly 64 hexadecimal characters.",
    );
  });
});
