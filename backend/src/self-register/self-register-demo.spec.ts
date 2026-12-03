import { DataSource, EntityManager } from "typeorm";
import { JwtService } from "@nestjs/jwt";
import { SurveyFormService } from "../bll/services/survey-form.service";
import { SelfRegisterAuditService } from "./self-register-audit.service";
import { SelfRegisterService } from "./self-register.service";

describe("SelfRegisterService local demo mode", () => {
  const originalEnvironment = {
    nodeEnv: process.env.NODE_ENV,
    skipOtp: process.env.SELF_REGISTER_LOCAL_DEMO_SKIP_OTP,
    otpSecret: process.env.OTP_HMAC_SECRET,
    guestSecret: process.env.GUEST_JWT_SECRET,
    staffSecret: process.env.JWT_SECRET,
  };

  afterEach(() => {
    if (originalEnvironment.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment.nodeEnv;
    if (originalEnvironment.skipOtp === undefined) {
      delete process.env.SELF_REGISTER_LOCAL_DEMO_SKIP_OTP;
    } else {
      process.env.SELF_REGISTER_LOCAL_DEMO_SKIP_OTP = originalEnvironment.skipOtp;
    }
    if (originalEnvironment.otpSecret === undefined) {
      delete process.env.OTP_HMAC_SECRET;
    } else {
      process.env.OTP_HMAC_SECRET = originalEnvironment.otpSecret;
    }
    if (originalEnvironment.guestSecret === undefined) {
      delete process.env.GUEST_JWT_SECRET;
    } else {
      process.env.GUEST_JWT_SECRET = originalEnvironment.guestSecret;
    }
    if (originalEnvironment.staffSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalEnvironment.staffSecret;
  });

  it("allows repeated local demo registrations without creating or sending an OTP", async () => {
    process.env.NODE_ENV = "development";
    process.env.SELF_REGISTER_LOCAL_DEMO_SKIP_OTP = "true";
    process.env.OTP_HMAC_SECRET = "otp-secret-for-unit-test-only-000000";
    process.env.GUEST_JWT_SECRET = "guest-secret-for-unit-test-only-000000";
    process.env.JWT_SECRET = "staff-secret-for-unit-test-only-000000";

    const managerQuery = jest.fn(async (sql: string) => {
      if (sql.includes("guest_rate_limits")) return [{ request_count: 8 }];
      if (sql.includes("INSERT INTO public.respondents")) {
        return [{ id: "respondent-id", inserted: true }];
      }
      if (sql.includes("INSERT INTO public.guest_devices")) {
        return [{ id: "device-id" }];
      }
      if (sql.includes("INSERT INTO public.guest_sessions")) {
        return [{ id: "session-id" }];
      }
      return [];
    });
    const manager = { query: managerQuery } as unknown as EntityManager;
    const dataSource = {
      transaction: jest.fn(
        async (callback: (entityManager: EntityManager) => Promise<unknown>) =>
          callback(manager),
      ),
      query: jest.fn(),
    } as unknown as DataSource;
    const jwtService = {
      signAsync: jest.fn().mockResolvedValue("demo-access-token"),
    } as unknown as JwtService;
    const audit = {
      log: jest.fn(),
      logInTransaction: jest.fn().mockResolvedValue(undefined),
    } as unknown as SelfRegisterAuditService;
    const surveyFormService = {} as SurveyFormService;
    const service = new SelfRegisterService(
      dataSource,
      jwtService,
      surveyFormService,
      audit,
    );

    const result = await service.register(
      { email: "demo@example.invalid", phone: "+12025550123" },
      { ipAddress: "127.0.0.1", userAgent: "unit-test" },
    );

    expect(result).toEqual({
      message:
        "Local demo access granted. Email verification is disabled on this computer.",
      demo_mode: true,
      tokens: {
        access_token: "demo-access-token",
        refresh_token: expect.any(String),
        expires_in: 900,
      },
    });
    expect(
      managerQuery.mock.calls.some(([sql]) =>
        sql.includes("INSERT INTO public.registration_otps"),
      ),
    ).toBe(false);
    expect(dataSource.query).not.toHaveBeenCalled();
    expect(jwtService.signAsync).toHaveBeenCalledTimes(1);
    expect(audit.logInTransaction).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: "registration.demo_access_granted",
        eventData: expect.objectContaining({ local_demo_otp_skip: true }),
      }),
    );
  });
});
