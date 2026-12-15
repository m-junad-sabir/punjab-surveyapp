import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "crypto";

const KEY_VERSION = "v1";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getKey(envName: "DATA_ENCRYPTION_KEY" | "BLIND_INDEX_KEY"): Buffer {
  const hex = process.env[envName] ?? "";
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new Error(
      `${envName} must be set to exactly 64 hexadecimal characters.`,
    );
  }
  return Buffer.from(hex, "hex");
}

function decodeBase64(value: string): Buffer {
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) {
    throw new Error("Invalid encrypted field format.");
  }
  return decoded;
}

export function validateFieldCryptoKeys(): void {
  getKey("DATA_ENCRYPTION_KEY");
  getKey("BLIND_INDEX_KEY");
}

export function encryptField(value: string | null): string | null {
  if (value === null) return null;

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(
    "aes-256-gcm",
    getKey("DATA_ENCRYPTION_KEY"),
    iv,
  );
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    KEY_VERSION,
    iv.toString("base64"),
    authTag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

export function decryptField(value: string | null): string | null {
  if (value === null) return null;

  const parts = value.split(":");
  if (parts.length !== 4 || parts[0] !== KEY_VERSION) {
    throw new Error("Invalid encrypted field format.");
  }

  const iv = decodeBase64(parts[1]);
  const authTag = decodeBase64(parts[2]);
  const ciphertext = decodeBase64(parts[3]);
  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error("Invalid encrypted field format.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    getKey("DATA_ENCRYPTION_KEY"),
    iv,
  );
  decipher.setAuthTag(authTag);
  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}

export function blindIndex(value: string): string {
  return createHmac("sha256", getKey("BLIND_INDEX_KEY"))
    .update(value, "utf8")
    .digest("hex");
}
