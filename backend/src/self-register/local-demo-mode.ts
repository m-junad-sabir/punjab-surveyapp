export interface DemoModeEnvironment {
  NODE_ENV?: string;
  SELF_REGISTER_LOCAL_DEMO_SKIP_OTP?: string;
}

export function isLocalDemoOtpSkipEnabled(
  environment: DemoModeEnvironment = process.env,
): boolean {
  if (environment.SELF_REGISTER_LOCAL_DEMO_SKIP_OTP !== "true") return false;
  if (environment.NODE_ENV !== "development") {
    throw new Error(
      "SELF_REGISTER_LOCAL_DEMO_SKIP_OTP is allowed only when NODE_ENV=development.",
    );
  }
  return true;
}
