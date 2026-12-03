import { isLocalDemoOtpSkipEnabled } from "./local-demo-mode";

describe("isLocalDemoOtpSkipEnabled", () => {
  it("is disabled unless explicitly enabled", () => {
    expect(
      isLocalDemoOtpSkipEnabled({
        NODE_ENV: "development",
        SELF_REGISTER_LOCAL_DEMO_SKIP_OTP: "false",
      }),
    ).toBe(false);
  });

  it("allows the explicit development-only setting", () => {
    expect(
      isLocalDemoOtpSkipEnabled({
        NODE_ENV: "development",
        SELF_REGISTER_LOCAL_DEMO_SKIP_OTP: "true",
      }),
    ).toBe(true);
  });

  it.each(["production", "test", undefined])(
    "rejects OTP bypass when NODE_ENV is %s",
    (nodeEnv) => {
      expect(() =>
        isLocalDemoOtpSkipEnabled({
          NODE_ENV: nodeEnv,
          SELF_REGISTER_LOCAL_DEMO_SKIP_OTP: "true",
        }),
      ).toThrow("allowed only when NODE_ENV=development");
    },
  );
});
