import { createHmac, randomInt, timingSafeEqual } from "crypto";

export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function hashOtpCode(code: string, otpId: string, secret: string): Buffer {
  return createHmac("sha256", secret)
    .update(`${otpId}:${code}`, "utf8")
    .digest();
}

export function verifyOtpCode(
  code: string,
  otpId: string,
  storedHash: Buffer,
  secret: string,
): boolean {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
  if (!Buffer.isBuffer(storedHash) || storedHash.length !== 32) return false;

  const candidate = hashOtpCode(code, otpId, secret);
  return timingSafeEqual(candidate, storedHash);
}
