import { generateOtpCode, hashOtpCode, verifyOtpCode } from "./otp-crypto";

describe("self-registration OTP crypto", () => {
  const secret = "test-only-secret-value-that-is-long-enough";
  const otpId = "a875b1b8-bf72-47ef-8c4f-94d95d49e287";

  it("generates a six-digit decimal code", () => {
    expect(generateOtpCode()).toMatch(/^\d{6}$/);
  });

  it("verifies the matching code and binds the digest to its OTP id", () => {
    const hash = hashOtpCode("023456", otpId, secret);

    expect(verifyOtpCode("023456", otpId, hash, secret)).toBe(true);
    expect(verifyOtpCode("023456", "other-id", hash, secret)).toBe(false);
    expect(verifyOtpCode("123456", otpId, hash, secret)).toBe(false);
  });

  it("rejects malformed codes and malformed stored hashes", () => {
    expect(verifyOtpCode("12345", otpId, Buffer.alloc(32), secret)).toBe(false);
    expect(verifyOtpCode("123456", otpId, Buffer.alloc(31), secret)).toBe(false);
  });
});
