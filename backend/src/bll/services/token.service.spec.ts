import { Test, TestingModule } from "@nestjs/testing";
import { JwtService } from "@nestjs/jwt";
import { getDataSourceToken } from "@nestjs/typeorm";
import { UnauthorizedException } from "@nestjs/common";
import { createHmac } from "crypto";
import { TokenService } from "./token.service";
import { AuditService } from "./audit.service";

const STAFF_JWT_SECRET = "test-staff-jwt-secret-that-is-at-least-32-characters";
const GUEST_ACCESS_KEY_CONTEXT = "punjab-surveyapp:guest-access-token:v1";
const RESPONDENT_ID = "123e4567-e89b-42d3-a456-426614174000";
const DEVICE_ID = "223e4567-e89b-42d3-a456-426614174000";
const SESSION_ID = "323e4567-e89b-42d3-a456-426614174000";

function makeGuestToken(typ: string, exp: number): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: RESPONDENT_ID,
      device_id: DEVICE_ID,
      session_id: SESSION_ID,
      scope: ["form:read"],
      typ,
      iss: "punjab-surveyapp-guest",
      aud: "punjab-surveyapp-guest-api",
      iat: now,
      exp,
    }),
  ).toString("base64url");
  const guestKey = createHmac("sha256", STAFF_JWT_SECRET)
    .update(GUEST_ACCESS_KEY_CONTEXT)
    .digest();
  const signingInput = `${header}.${payload}`;
  const signature = createHmac("sha256", guestKey)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

describe("TokenService", () => {
  let moduleRef: TestingModule;
  let service: TokenService;
  let query: jest.Mock;
  let transaction: jest.Mock;
  let logInTransaction: jest.Mock;
  const originalJwtSecret = process.env.JWT_SECRET;

  beforeEach(async () => {
    process.env.JWT_SECRET = STAFF_JWT_SECRET;
    query = jest.fn();
    const manager = { query };
    transaction = jest.fn(async (callback) => callback(manager));
    logInTransaction = jest.fn().mockResolvedValue({});

    moduleRef = await Test.createTestingModule({
      providers: [
        TokenService,
        {
          provide: AuditService,
          useValue: { logInTransaction },
        },
        { provide: JwtService, useValue: new JwtService({}) },
        {
          provide: getDataSourceToken(),
          useValue: { transaction },
        },
      ],
    }).compile();

    service = moduleRef.get(TokenService);
  });

  afterEach(async () => {
    await moduleRef.close();
    jest.useRealTimers();
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it("generates a cryptographically random URL-safe invite token", () => {
    const token = service.generateInviteToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(service.generateInviteToken()).not.toBe(token);
  });

  it("hashes token strings to SHA-256 bytes", () => {
    expect(service.hashToken("invite-token").toString("hex")).toBe(
      "f9e3c47d452a8fab2dc56ef07d766534cb2cd31c5f63de7107412acc65daa5b8",
    );
    expect(service.hashToken("invite-token")).toHaveLength(32);
  });

  it("signs guest-only access claims with a 15-minute expiry", async () => {
    const accessToken = await service.signGuestAccessToken({
      sub: RESPONDENT_ID,
      device_id: DEVICE_ID,
      session_id: SESSION_ID,
      scope: ["form:read", "submission:write"],
    });

    const claims = await service.verifyGuestAccessToken(accessToken);

    expect(claims).toMatchObject({
      sub: RESPONDENT_ID,
      device_id: DEVICE_ID,
      session_id: SESSION_ID,
      scope: ["form:read", "submission:write"],
      typ: "guest",
    });
    expect(claims.exp - claims.iat!).toBe(15 * 60);
  });

  it("does not accept staff-key JWTs on the guest verifier", async () => {
    const staffTokenService = new JwtService({ secret: STAFF_JWT_SECRET });
    const staffSignedGuestToken = await staffTokenService.signAsync(
      {
        sub: RESPONDENT_ID,
        device_id: DEVICE_ID,
        session_id: SESSION_ID,
        scope: ["form:read"],
        typ: "guest",
      },
      {
        algorithm: "HS256",
        audience: "punjab-surveyapp-guest-api",
        expiresIn: 900,
        issuer: "punjab-surveyapp-guest",
      },
    );

    await expect(
      service.verifyGuestAccessToken(staffSignedGuestToken),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("rejects expired access tokens", async () => {
    const expiredToken = makeGuestToken(
      "guest",
      Math.floor(Date.now() / 1000) - 1,
    );

    await expect(
      service.verifyGuestAccessToken(expiredToken),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("rejects a token with a tampered signature", async () => {
    const accessToken = await service.signGuestAccessToken({
      sub: RESPONDENT_ID,
      device_id: DEVICE_ID,
      session_id: SESSION_ID,
      scope: ["form:read"],
    });
    const [header, payload, signature] = accessToken.split(".");
    const changedSignature = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;

    await expect(
      service.verifyGuestAccessToken(
        `${header}.${payload}.${changedSignature}`,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("rejects a correctly signed token with a non-guest typ claim", async () => {
    const validUntil = Math.floor(Date.now() / 1000) + 900;
    await expect(
      service.verifyGuestAccessToken(makeGuestToken("staff", validUntil)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("revokes the session and denies a previously consumed refresh token", async () => {
    const oldRefreshToken = "A".repeat(43);
    const oldRefreshHash = service.hashToken(oldRefreshToken);
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM public.guest_refresh_tokens rt")) {
        return [
          {
            token_id: "423e4567-e89b-42d3-a456-426614174000",
            session_id: SESSION_ID,
            token_hash: oldRefreshHash,
            token_expires_at: new Date(Date.now() + 60_000),
            consumed_at: new Date(),
            respondent_id: RESPONDENT_ID,
            device_id: DEVICE_ID,
            current_token_hash: service.hashToken("B".repeat(43)),
            refresh_expires_at: new Date(Date.now() + 60_000),
            session_revoked_at: null,
            org_code: "CHAMBER-1",
            respondent_active: true,
            device_active: true,
          },
        ];
      }
      return [];
    });

    await expect(
      service.rotateRefreshToken(oldRefreshToken),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE public.guest_sessions"),
      [SESSION_ID],
    );
    expect(logInTransaction).toHaveBeenCalledTimes(2);
    expect(logInTransaction.mock.calls[0][1]).toMatchObject({
      type: "session.revoked",
      outcome: "SUCCESS",
      respondentId: RESPONDENT_ID,
    });
    expect(logInTransaction.mock.calls[1][1]).toMatchObject({
      type: "access.denied",
      outcome: "DENIED",
      respondentId: RESPONDENT_ID,
    });
    expect(JSON.stringify(logInTransaction.mock.calls)).not.toContain(
      oldRefreshToken,
    );
  });

  it("rotates a current refresh token and returns a fresh guest access token", async () => {
    const currentRefreshToken = "C".repeat(43);
    const currentRefreshHash = service.hashToken(currentRefreshToken);
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM public.guest_refresh_tokens rt")) {
        return [
          {
            token_id: "423e4567-e89b-42d3-a456-426614174000",
            session_id: SESSION_ID,
            token_hash: currentRefreshHash,
            token_expires_at: new Date(Date.now() + 60_000),
            consumed_at: null,
            respondent_id: RESPONDENT_ID,
            device_id: DEVICE_ID,
            current_token_hash: currentRefreshHash,
            refresh_expires_at: new Date(Date.now() + 60_000),
            session_revoked_at: null,
            org_code: "CHAMBER-1",
            respondent_active: true,
            device_active: true,
          },
        ];
      }
      if (sql.includes("UPDATE public.guest_sessions")) {
        return [{ id: SESSION_ID }];
      }
      return [];
    });

    const tokens = await service.rotateRefreshToken(currentRefreshToken);
    const claims = await service.verifyGuestAccessToken(tokens.access_token);

    expect(tokens.refresh_token).not.toBe(currentRefreshToken);
    expect(tokens.expires_in).toBe(15 * 60);
    expect(claims).toMatchObject({
      sub: RESPONDENT_ID,
      device_id: DEVICE_ID,
      session_id: SESSION_ID,
      typ: "guest",
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO public.guest_refresh_tokens"),
      [SESSION_ID, service.hashToken(tokens.refresh_token), expect.any(Date)],
    );
    expect(logInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "session.refreshed",
        outcome: "SUCCESS",
        respondentId: RESPONDENT_ID,
      }),
    );
  });
});
