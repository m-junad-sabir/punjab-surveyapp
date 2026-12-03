import { Injectable, UnauthorizedException } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { JwtService } from "@nestjs/jwt";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { DataSource, EntityManager } from "typeorm";
import { AuditActorType, AuditEventType, AuditService } from "./audit.service";

export const GUEST_ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

export const GUEST_SCOPES = ["form:read", "submission:write"] as const;
export type GuestScope = (typeof GUEST_SCOPES)[number];

export interface GuestAccessTokenInput {
  sub: string;
  device_id: string;
  session_id: string;
  scope: GuestScope[];
}

export interface GuestAccessTokenClaims {
  sub: string;
  device_id: string;
  session_id: string;
  scope: GuestScope[];
  typ: "guest";
  exp: number;
  iat?: number;
  iss?: string;
  aud?: string | string[];
}

interface RefreshTokenRow {
  token_id: string;
  session_id: string;
  token_hash: Buffer;
  token_expires_at: Date | string;
  consumed_at: Date | string | null;
  respondent_id: string;
  device_id: string;
  current_token_hash: Buffer;
  refresh_expires_at: Date | string;
  session_revoked_at: Date | string | null;
  respondent_active: boolean;
  device_active: boolean;
}

type RotationResult =
  | {
      status: "rotated";
      access_token: string;
      refresh_token: string;
      expires_in: number;
    }
  | { status: "denied" };

const GUEST_ACCESS_TOKEN_ISSUER = "punjab-surveyapp-guest";
const GUEST_ACCESS_TOKEN_AUDIENCE = "punjab-surveyapp-guest-api";
const GUEST_ACCESS_TOKEN_KEY_CONTEXT = "punjab-surveyapp:guest-access-token:v1";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RANDOM_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const JWT_VALIDATION_ERROR_NAMES = new Set([
  "JsonWebTokenError",
  "NotBeforeError",
  "TokenExpiredError",
]);

@Injectable()
export class TokenService {
  private readonly guestJwtSecret: Buffer;

  constructor(
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {
    const staffJwtSecret = process.env.JWT_SECRET ?? "";
    if (staffJwtSecret.length < 32) {
      throw new Error(
        "JWT_SECRET must be set and at least 32 characters long.",
      );
    }

    this.guestJwtSecret = createHmac("sha256", staffJwtSecret)
      .update(GUEST_ACCESS_TOKEN_KEY_CONTEXT)
      .digest();
  }

  generateInviteToken(): string {
    return randomBytes(32).toString("base64url");
  }

  generateRefreshToken(): string {
    return randomBytes(32).toString("base64url");
  }

  hashToken(token: string): Buffer {
    return createHash("sha256").update(token, "utf8").digest();
  }

  signGuestAccessToken(input: GuestAccessTokenInput): Promise<string> {
    this.validateGuestAccessTokenInput(input);

    return this.jwtService.signAsync(
      {
        sub: input.sub,
        device_id: input.device_id,
        session_id: input.session_id,
        scope: [...input.scope],
        typ: "guest",
      },
      {
        algorithm: "HS256",
        audience: GUEST_ACCESS_TOKEN_AUDIENCE,
        expiresIn: GUEST_ACCESS_TOKEN_TTL_SECONDS,
        issuer: GUEST_ACCESS_TOKEN_ISSUER,
        secret: this.guestJwtSecret,
      },
    );
  }

  async verifyGuestAccessToken(token: string): Promise<GuestAccessTokenClaims> {
    if (typeof token !== "string" || !token || token.length > 8192) {
      throw new UnauthorizedException("Invalid guest access token");
    }

    let claims: GuestAccessTokenClaims;
    try {
      claims = await this.jwtService.verifyAsync<GuestAccessTokenClaims>(
        token,
        {
          algorithms: ["HS256"],
          audience: GUEST_ACCESS_TOKEN_AUDIENCE,
          issuer: GUEST_ACCESS_TOKEN_ISSUER,
          secret: this.guestJwtSecret,
        },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        JWT_VALIDATION_ERROR_NAMES.has(error.name)
      ) {
        throw new UnauthorizedException("Invalid guest access token");
      }
      throw error;
    }

    if (!claims || typeof claims !== "object") {
      throw new UnauthorizedException("Invalid guest access token");
    }

    if (
      claims.typ !== "guest" ||
      typeof claims.sub !== "string" ||
      !UUID_PATTERN.test(claims.sub) ||
      typeof claims.device_id !== "string" ||
      !UUID_PATTERN.test(claims.device_id) ||
      typeof claims.session_id !== "string" ||
      !UUID_PATTERN.test(claims.session_id) ||
      typeof claims.exp !== "number" ||
      !Array.isArray(claims.scope) ||
      claims.scope.length === 0 ||
      !claims.scope.every((scope) => GUEST_SCOPES.includes(scope)) ||
      new Set(claims.scope).size !== claims.scope.length
    ) {
      throw new UnauthorizedException("Invalid guest access token");
    }

    return claims;
  }

  async rotateRefreshToken(rawToken: string): Promise<{
    access_token: string;
    refresh_token: string;
    expires_in: number;
  }> {
    if (typeof rawToken !== "string" || !RANDOM_TOKEN_PATTERN.test(rawToken)) {
      await this.dataSource.transaction((manager) =>
        this.writeRefreshAudit(
          manager,
          AuditEventType.AccessDenied,
          "DENIED",
          null,
        ),
      );
      throw new UnauthorizedException("Invalid or expired guest refresh token");
    }

    const presentedHash = this.hashToken(rawToken);
    const result = await this.dataSource.transaction<RotationResult>(
      async (manager) => {
        const rows: RefreshTokenRow[] = await manager.query(
          `SELECT rt.id AS token_id,
                  rt.session_id,
                  rt.token_hash,
                  rt.expires_at AS token_expires_at,
                  rt.consumed_at,
                  gs.respondent_id,
                  gs.device_id,
                  gs.refresh_token_hash AS current_token_hash,
                  gs.refresh_expires_at,
                  gs.revoked_at AS session_revoked_at,
                  respondent.is_active AS respondent_active,
                  device.is_active AS device_active
             FROM public.guest_refresh_tokens rt
             JOIN public.guest_sessions gs ON gs.id = rt.session_id
             JOIN public.respondents respondent ON respondent.id = gs.respondent_id
             JOIN public.guest_devices device
               ON device.id = gs.device_id
              AND device.respondent_id = gs.respondent_id
            WHERE rt.token_hash = $1
            FOR UPDATE OF rt, gs, respondent, device`,
          [presentedHash],
        );
        const row = rows[0];

        if (
          !row ||
          !this.constantTimeHashEquals(presentedHash, row.token_hash)
        ) {
          await this.writeRefreshAudit(
            manager,
            AuditEventType.AccessDenied,
            "DENIED",
            null,
          );
          return { status: "denied" };
        }

        const storedHashMatches = this.constantTimeHashEquals(
          presentedHash,
          row.current_token_hash,
        );
        if (row.consumed_at || !storedHashMatches) {
          await this.revokeForRefreshReuse(manager, row);
          return { status: "denied" };
        }

        if (
          row.session_revoked_at ||
          !row.respondent_active ||
          !row.device_active ||
          this.dateMillis(row.token_expires_at) <= Date.now() ||
          this.dateMillis(row.refresh_expires_at) <= Date.now()
        ) {
          const reason = row.session_revoked_at
            ? "SESSION_REVOKED"
            : !row.respondent_active || !row.device_active
              ? "RESPONDENT_OR_DEVICE_INACTIVE"
              : "REFRESH_EXPIRED";
          await this.consumeRefreshToken(manager, row.token_id);
          await manager.query(
            `UPDATE public.guest_sessions
                SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
                    revoke_reason = COALESCE(revoke_reason, $2)
              WHERE id = $1`,
            [row.session_id, reason],
          );
          if (!row.session_revoked_at) {
            await this.writeRefreshAudit(
              manager,
              AuditEventType.SessionRevoked,
              "SUCCESS",
              row,
            );
          }
          await this.writeRefreshAudit(
            manager,
            AuditEventType.AccessDenied,
            "DENIED",
            row,
          );
          return { status: "denied" };
        }

        const refreshToken = this.generateRefreshToken();
        const nextRefreshHash = this.hashToken(refreshToken);
        const accessToken = await this.signGuestAccessToken({
          sub: row.respondent_id,
          device_id: row.device_id,
          session_id: row.session_id,
          scope: [...GUEST_SCOPES],
        });

        await this.consumeRefreshToken(manager, row.token_id);
        await manager.query(
          `INSERT INTO public.guest_refresh_tokens
             (session_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [row.session_id, nextRefreshHash, row.refresh_expires_at],
        );
        const updatedSessions: Array<{ id: string }> = await manager.query(
          `UPDATE public.guest_sessions
              SET refresh_token_hash = $2,
                  last_refreshed_at = CURRENT_TIMESTAMP
            WHERE id = $1
              AND revoked_at IS NULL
              AND refresh_token_hash = $3
          RETURNING id`,
          [row.session_id, nextRefreshHash, presentedHash],
        );
        if (updatedSessions.length !== 1) {
          throw new Error(
            "Guest refresh session changed during token rotation.",
          );
        }

        await this.writeRefreshAudit(
          manager,
          AuditEventType.SessionRefreshed,
          "SUCCESS",
          row,
        );

        return {
          status: "rotated",
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: GUEST_ACCESS_TOKEN_TTL_SECONDS,
        };
      },
    );

    if (result.status === "denied") {
      throw new UnauthorizedException("Invalid or expired guest refresh token");
    }
    return result;
  }

  private validateGuestAccessTokenInput(input: GuestAccessTokenInput): void {
    if (
      !input ||
      typeof input.sub !== "string" ||
      !UUID_PATTERN.test(input.sub) ||
      typeof input.device_id !== "string" ||
      !UUID_PATTERN.test(input.device_id) ||
      typeof input.session_id !== "string" ||
      !UUID_PATTERN.test(input.session_id) ||
      !Array.isArray(input.scope) ||
      input.scope.length === 0 ||
      !input.scope.every((scope) => GUEST_SCOPES.includes(scope)) ||
      new Set(input.scope).size !== input.scope.length
    ) {
      throw new TypeError("Invalid guest access token claims.");
    }
  }

  private constantTimeHashEquals(left: Buffer, right: Buffer): boolean {
    return (
      Buffer.isBuffer(left) &&
      Buffer.isBuffer(right) &&
      left.length === 32 &&
      right.length === 32 &&
      timingSafeEqual(left, right)
    );
  }

  private dateMillis(value: Date | string): number {
    return value instanceof Date ? value.getTime() : new Date(value).getTime();
  }

  private async consumeRefreshToken(
    manager: EntityManager,
    tokenId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE public.guest_refresh_tokens
          SET consumed_at = COALESCE(consumed_at, CURRENT_TIMESTAMP)
        WHERE id = $1`,
      [tokenId],
    );
  }

  private async revokeForRefreshReuse(
    manager: EntityManager,
    row: RefreshTokenRow,
  ): Promise<void> {
    await this.consumeRefreshToken(manager, row.token_id);
    await manager.query(
      `UPDATE public.guest_sessions
          SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
              revoke_reason = COALESCE(revoke_reason, 'REFRESH_TOKEN_REUSE')
        WHERE id = $1`,
      [row.session_id],
    );
    await this.writeRefreshAudit(
      manager,
      AuditEventType.SessionRevoked,
      "SUCCESS",
      row,
    );
    await this.writeRefreshAudit(
      manager,
      AuditEventType.AccessDenied,
      "DENIED",
      row,
    );
  }

  private async writeRefreshAudit(
    manager: EntityManager,
    eventType: AuditEventType,
    outcome: "SUCCESS" | "DENIED",
    row: RefreshTokenRow | null,
  ): Promise<void> {
    await this.auditService.logInTransaction(manager, {
      type: eventType,
      outcome,
      actorType: row ? AuditActorType.Guest : AuditActorType.Anonymous,
      respondentId: row?.respondent_id ?? null,
      deviceId: row?.device_id ?? null,
      sessionId: row?.session_id ?? null,
      targetType: row ? "guest_session" : "guest_refresh_token",
      targetId: row?.session_id ?? null,
    });
  }
}
