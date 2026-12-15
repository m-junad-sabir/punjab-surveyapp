import { DataSource, EntityManager } from "typeorm";
import { JwtService } from "@nestjs/jwt";
import { SurveyFormService } from "../bll/services/survey-form.service";
import { SelfRegisterAuditService } from "./self-register-audit.service";
import { SelfRegisterService } from "./self-register.service";
import { blindIndex, decryptField } from "../utils/fieldCrypto";

describe("SelfRegisterService local demo mode", () => {
  const originalEnvironment = {
    nodeEnv: process.env.NODE_ENV,
    skipOtp: process.env.SELF_REGISTER_LOCAL_DEMO_SKIP_OTP,
    otpSecret: process.env.OTP_HMAC_SECRET,
    guestSecret: process.env.GUEST_JWT_SECRET,
    staffSecret: process.env.JWT_SECRET,
    encryptionKey: process.env.DATA_ENCRYPTION_KEY,
    blindIndexKey: process.env.BLIND_INDEX_KEY,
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
    if (originalEnvironment.encryptionKey === undefined) {
      delete process.env.DATA_ENCRYPTION_KEY;
    } else {
      process.env.DATA_ENCRYPTION_KEY = originalEnvironment.encryptionKey;
    }
    if (originalEnvironment.blindIndexKey === undefined) {
      delete process.env.BLIND_INDEX_KEY;
    } else {
      process.env.BLIND_INDEX_KEY = originalEnvironment.blindIndexKey;
    }
  });

  it("allows repeated local demo registrations without creating or sending an OTP", async () => {
    process.env.NODE_ENV = "development";
    process.env.SELF_REGISTER_LOCAL_DEMO_SKIP_OTP = "true";
    process.env.OTP_HMAC_SECRET = "otp-secret-for-unit-test-only-000000";
    process.env.GUEST_JWT_SECRET = "guest-secret-for-unit-test-only-000000";
    process.env.JWT_SECRET = "staff-secret-for-unit-test-only-000000";
    process.env.DATA_ENCRYPTION_KEY = "11".repeat(32);
    process.env.BLIND_INDEX_KEY = "22".repeat(32);

    const managerQuery = jest.fn(
      async (sql: string, parameters?: unknown[]) => {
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
      },
    );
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
    const logInTransaction = jest.fn().mockResolvedValue(undefined);
    const audit = {
      log: jest.fn(),
      logInTransaction,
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
    const respondentInsert = managerQuery.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO public.respondents"),
    );
    if (!respondentInsert) {
      throw new Error("Respondent insert was not executed.");
    }
    const [insertSql, insertParameters] = respondentInsert;
    expect(insertSql).toContain("email_encrypted, email_hash");
    expect(insertSql).toContain("phone_encrypted, phone_hash");
    expect(insertSql).toContain(
      "ON CONFLICT (email_hash) WHERE email_hash IS NOT NULL",
    );
    expect(insertSql).not.toContain("email_normalized");
    expect(insertSql).not.toContain("phone_e164");

    const [encryptedEmail, emailHash, encryptedPhone, phoneHash] =
      insertParameters ?? [];
    if (
      typeof encryptedEmail !== "string" ||
      typeof emailHash !== "string" ||
      typeof encryptedPhone !== "string" ||
      typeof phoneHash !== "string"
    ) {
      throw new Error("Respondent insert did not use encrypted contact values.");
    }
    expect(decryptField(encryptedEmail)).toBe("demo@example.invalid");
    expect(emailHash).toBe(blindIndex("demo@example.invalid"));
    expect(decryptField(encryptedPhone)).toBe("+12025550123");
    expect(phoneHash).toBe(blindIndex("+12025550123"));
    expect(insertParameters).not.toContain("demo@example.invalid");
    expect(insertParameters).not.toContain("+12025550123");
    expect(audit.logInTransaction).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: "registration.requested",
        eventData: expect.objectContaining({
          masked_identifier: "d***@example.invalid",
        }),
      }),
    );
    expect(
      logInTransaction.mock.calls.some(([, event]) => {
        const serializedEvent = JSON.stringify(event);
        return (
          serializedEvent.includes("demo@example.invalid") ||
          serializedEvent.includes("+12025550123")
        );
      }),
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
