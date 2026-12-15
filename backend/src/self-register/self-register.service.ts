import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { JwtService } from "@nestjs/jwt";
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "crypto";
import { DataSource, EntityManager } from "typeorm";
import * as nodemailer from "nodemailer";
import { SurveyFormService } from "../bll/services/survey-form.service";
import { SelfRegisterAuditService } from "./self-register-audit.service";
import { SelfRegisterClaims } from "./self-register-guest.guard";
import {
  generateOtpCode,
  hashOtpCode,
  verifyOtpCode,
} from "./otp-crypto";
import { describeSmtpFailure } from "./smtp-diagnostics";
import { isLocalDemoOtpSkipEnabled } from "./local-demo-mode";
import { blindIndex, encryptField } from "../utils/fieldCrypto";
import {
  RefreshGuestTokenDto,
  SaveGuestAnswersDto,
  SelfRegisterDto,
  SubmitGuestSurveyDto,
  VerifyOtpDto,
} from "./self-register.dto";

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const DEMO_EMAIL_HOURLY_REGISTRATION_LIMIT = 20;
const DEMO_EMAIL_DAILY_REGISTRATION_LIMIT = 50;
const GENERIC_REGISTER_MESSAGE =
  "If the information can be verified, a code will be sent to that email address.";
const ISSUER = "punjab-self-register";
const AUDIENCE = "punjab-self-register-api";

interface RegisterRequestMetadata {
  ipAddress: string | null;
  userAgent: string | null;
}

interface OtpRow {
  respondent_id: string;
  code_hash: Buffer;
  attempts: number;
  expires_at: Date | string;
  consumed_at: Date | string | null;
  respondent_active: boolean;
}

interface RefreshRow {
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

interface GuestTokenPair {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

type RegistrationOutcome =
  | { kind: "demo"; tokens: GuestTokenPair }
  | { kind: "otp"; id: string; respondentId: string; code: string };

function requireSecret(name: string): string {
  const value = process.env[name] ?? "";
  if (Buffer.byteLength(value, "utf8") < 32) {
    throw new Error(`${name} must be set and at least 32 bytes long.`);
  }
  return value;
}

function hashRefreshToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

function constantTimeHashEquals(left: Buffer, right: Buffer): boolean {
  return (
    Buffer.isBuffer(left) &&
    Buffer.isBuffer(right) &&
    left.length === 32 &&
    right.length === 32 &&
    timingSafeEqual(left, right)
  );
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

function parseDate(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function waitFor(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

@Injectable()
export class SelfRegisterService {
  private readonly logger = new Logger(SelfRegisterService.name);
  private readonly otpSecret = requireSecret("OTP_HMAC_SECRET");
  private readonly guestJwtSecret = requireSecret("GUEST_JWT_SECRET");
  private readonly skipOtpForLocalDemo = isLocalDemoOtpSkipEnabled();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    private readonly surveyFormService: SurveyFormService,
    private readonly audit: SelfRegisterAuditService,
  ) {
    if (
      this.guestJwtSecret === (process.env.JWT_SECRET ?? "") &&
      process.env.JWT_SECRET
    ) {
      throw new Error("GUEST_JWT_SECRET must differ from JWT_SECRET.");
    }
  }

  async register(
    dto: SelfRegisterDto,
    metadata: RegisterRequestMetadata,
  ): Promise<
    | { message: string; challenge_id: string }
    | { message: string; demo_mode: true; tokens: GuestTokenPair }
  > {
    const startedAt = Date.now();
    const email = dto.email.trim().toLowerCase();
    const phone = dto.phone.trim();
    const emailMask = maskEmail(email);
    const challengeId = randomUUID();
    const emailHourlyLimit = this.skipOtpForLocalDemo
      ? DEMO_EMAIL_HOURLY_REGISTRATION_LIMIT
      : 5;
    const emailDailyLimit = this.skipOtpForLocalDemo
      ? DEMO_EMAIL_DAILY_REGISTRATION_LIMIT
      : 5;

    const registration = await this.dataSource.transaction<RegistrationOutcome | null>(async (manager) => {
      const ipAllowed = await this.consumeRateLimit(
        manager,
        "register:ip:hour",
        metadata.ipAddress ?? "unknown",
        20,
        60 * 60 * 1000,
      );
      const emailAllowed = await this.consumeRateLimit(
        manager,
        "register:email:hour",
        email,
        emailHourlyLimit,
        60 * 60 * 1000,
      );
      const dailyEmailAllowed = await this.consumeRateLimit(
        manager,
        "register:email:day",
        email,
        emailDailyLimit,
        24 * 60 * 60 * 1000,
      );

      await this.audit.logInTransaction(manager, {
        action: "registration.requested",
        outcome: ipAllowed && emailAllowed && dailyEmailAllowed ? "SUCCESS" : "DENIED",
        actorType: "anonymous",
        targetType: "guest_registration",
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        eventData: {
          masked_identifier: emailMask,
          local_demo_otp_skip: this.skipOtpForLocalDemo,
        },
      });

      if (!ipAllowed || !emailAllowed || !dailyEmailAllowed) {
        await this.audit.logInTransaction(manager, {
          action: "access.denied",
          outcome: "DENIED",
          actorType: "anonymous",
          targetType: "guest_registration",
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          eventData: { masked_identifier: emailMask },
        });
        return null;
      }

      const respondents: Array<{ id: string; inserted: boolean }> =
        await manager.query(
          `INSERT INTO public.respondents
             (email_encrypted, email_hash, phone_encrypted, phone_hash, membership_status)
           VALUES ($1, $2, $3, $4, 'unverified')
           ON CONFLICT (email_hash) WHERE email_hash IS NOT NULL
           DO UPDATE SET phone_encrypted = EXCLUDED.phone_encrypted,
                         phone_hash = EXCLUDED.phone_hash
           RETURNING id, (xmax = 0) AS inserted`,
          [
            encryptField(email),
            blindIndex(email),
            encryptField(phone),
            blindIndex(phone),
          ],
        );
      const respondent = respondents[0];
      if (!respondent) throw new Error("Respondent registration failed.");

      if (respondent.inserted) {
        await this.audit.logInTransaction(manager, {
          action: "respondent.created",
          outcome: "SUCCESS",
          actorType: "anonymous",
          respondentId: respondent.id,
          targetType: "respondent",
          targetId: respondent.id,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          eventData: { masked_identifier: emailMask },
        });
      }

      await manager.query(
        `UPDATE public.registration_otps
            SET consumed_at = COALESCE(consumed_at, CURRENT_TIMESTAMP)
          WHERE respondent_id = $1
            AND consumed_at IS NULL`,
        [respondent.id],
      );

      if (this.skipOtpForLocalDemo) {
        const session = await this.createGuestSession(manager, respondent.id);
        await this.audit.logInTransaction(manager, {
          action: "registration.demo_access_granted",
          outcome: "SUCCESS",
          actorType: "anonymous",
          respondentId: respondent.id,
          targetType: "guest_session",
          targetId: session.sessionId,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          eventData: {
            masked_identifier: emailMask,
            local_demo_otp_skip: true,
          },
        });
        await this.audit.logInTransaction(manager, {
          action: "device.registered",
          outcome: "SUCCESS",
          actorType: "GUEST",
          respondentId: respondent.id,
          targetType: "guest_device",
          targetId: session.deviceId,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          eventData: { local_demo_mode: true },
        });
        return { kind: "demo", tokens: session.tokens };
      }

      const code = generateOtpCode();
      await manager.query(
        `INSERT INTO public.registration_otps
           (id, respondent_id, code_hash, expires_at, ip)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          challengeId,
          respondent.id,
          hashOtpCode(code, challengeId, this.otpSecret),
          new Date(Date.now() + OTP_TTL_MS),
          metadata.ipAddress,
        ],
      );

      return {
        kind: "otp",
        id: challengeId,
        respondentId: respondent.id,
        code,
      };
    });

    if (!registration) {
      if (this.skipOtpForLocalDemo) {
        throw new HttpException(
          "Demo access is temporarily unavailable. Please try again later.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return { message: GENERIC_REGISTER_MESSAGE, challenge_id: challengeId };
    }

    if (registration.kind === "demo") {
      return {
        message: "Local demo access granted. Email verification is disabled on this computer.",
        demo_mode: true,
        tokens: registration.tokens,
      };
    }

    if (registration.kind === "otp") {
      let delivered = false;
      try {
        await this.sendOtpEmail(email, registration.code);
        delivered = true;
      } catch (error: unknown) {
        this.logger.warn(
          `OTP email delivery failed (${describeSmtpFailure(error)}); recipient and code omitted.`,
        );
        await this.dataSource.query(
          `UPDATE public.registration_otps
              SET consumed_at = COALESCE(consumed_at, CURRENT_TIMESTAMP)
            WHERE id = $1`,
            [registration.id],
        );
      }

      await this.audit.log({
        action: delivered ? "otp.sent" : "otp.failed",
        outcome: delivered ? "SUCCESS" : "DENIED",
        actorType: "anonymous",
        respondentId: registration.respondentId,
        targetType: "registration_otp",
        targetId: registration.id,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        eventData: { masked_identifier: emailMask },
      });
    }

    const remaining = 500 - (Date.now() - startedAt);
    if (remaining > 0) await waitFor(remaining);
    return { message: GENERIC_REGISTER_MESSAGE, challenge_id: challengeId };
  }

  async verifyOtp(
    dto: VerifyOtpDto,
    metadata: RegisterRequestMetadata,
  ): Promise<GuestTokenPair> {
    const result = await this.dataSource.transaction(async (manager) => {
      const ipAllowed = await this.consumeRateLimit(
        manager,
        "otp:ip:hour",
        metadata.ipAddress ?? "unknown",
        20,
        60 * 60 * 1000,
      );
      const rows: OtpRow[] = await manager.query(
        `SELECT otp.respondent_id, otp.code_hash, otp.attempts,
                otp.expires_at, otp.consumed_at,
                respondent.is_active AS respondent_active
           FROM public.registration_otps otp
           JOIN public.respondents respondent ON respondent.id = otp.respondent_id
          WHERE otp.id = $1
          FOR UPDATE OF otp, respondent`,
        [dto.challenge_id],
      );
      const row = rows[0];
      const candidateMatches = verifyOtpCode(
        dto.code,
        dto.challenge_id,
        row?.code_hash ?? Buffer.alloc(32),
        this.otpSecret,
      );

      if (row) {
        const updated: Array<{ attempts: number }> = await manager.query(
          `UPDATE public.registration_otps
              SET attempts = attempts + 1
            WHERE id = $1
          RETURNING attempts`,
          [dto.challenge_id],
        );
        const valid =
          ipAllowed &&
          row.respondent_active &&
          !row.consumed_at &&
          parseDate(row.expires_at) > Date.now() &&
          Number(updated[0]?.attempts) <= MAX_OTP_ATTEMPTS &&
          candidateMatches;

        if (valid) {
          await manager.query(
            `UPDATE public.registration_otps
                SET consumed_at = CURRENT_TIMESTAMP
              WHERE id = $1`,
            [dto.challenge_id],
          );
          await manager.query(
            `UPDATE public.respondents
                SET email_verified_at = COALESCE(email_verified_at, CURRENT_TIMESTAMP)
              WHERE id = $1`,
            [row.respondent_id],
          );
          const session = await this.createGuestSession(
            manager,
            row.respondent_id,
          );
          await this.audit.logInTransaction(manager, {
            action: "otp.verified",
            outcome: "SUCCESS",
            actorType: "GUEST",
            respondentId: row.respondent_id,
            targetType: "registration_otp",
            targetId: dto.challenge_id,
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
          });
          await this.audit.logInTransaction(manager, {
            action: "device.registered",
            outcome: "SUCCESS",
            actorType: "GUEST",
            respondentId: row.respondent_id,
            targetType: "guest_device",
            targetId: session.deviceId,
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
          });
          return {
            status: "verified" as const,
            tokens: session.tokens,
          };
        }

        await this.audit.logInTransaction(manager, {
          action: "otp.failed",
          outcome: "DENIED",
          actorType: row.respondent_active ? "GUEST" : "anonymous",
          respondentId: row.respondent_id,
          targetType: "registration_otp",
          targetId: dto.challenge_id,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
        });
      }

      await this.audit.logInTransaction(manager, {
        action: "access.denied",
        outcome: "DENIED",
        actorType: row ? "GUEST" : "anonymous",
        respondentId: row?.respondent_id ?? null,
        targetType: "registration_otp",
        targetId: dto.challenge_id,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      });
      return { status: "denied" as const };
    });

    if (result.status === "denied") {
      throw new UnauthorizedException("Invalid or expired code.");
    }
    return result.tokens;
  }

  async refresh(
    dto: RefreshGuestTokenDto,
    metadata: RegisterRequestMetadata,
  ): Promise<GuestTokenPair> {
    const presentedHash = hashRefreshToken(dto.refresh_token);
    const result = await this.dataSource.transaction(async (manager) => {
      const rows: RefreshRow[] = await manager.query(
        `SELECT token.id AS token_id, token.session_id, token.token_hash,
                token.expires_at AS token_expires_at, token.consumed_at,
                session.respondent_id, session.device_id,
                session.refresh_token_hash AS current_token_hash,
                session.refresh_expires_at, session.revoked_at AS session_revoked_at,
                respondent.is_active AS respondent_active,
                device.is_active AS device_active
           FROM public.guest_refresh_tokens token
           JOIN public.guest_sessions session ON session.id = token.session_id
           JOIN public.respondents respondent ON respondent.id = session.respondent_id
           JOIN public.guest_devices device
             ON device.id = session.device_id
            AND device.respondent_id = session.respondent_id
          WHERE token.token_hash = $1
          FOR UPDATE OF token, session`,
        [presentedHash],
      );
      const row = rows[0];
      if (!row || !constantTimeHashEquals(presentedHash, row.token_hash)) {
        await this.audit.logInTransaction(manager, {
          action: "access.denied",
          outcome: "DENIED",
          actorType: "anonymous",
          targetType: "guest_refresh_token",
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
        });
        return { status: "denied" as const };
      }

      const storedHashMatches = constantTimeHashEquals(
        presentedHash,
        row.current_token_hash,
      );
      if (row.consumed_at || !storedHashMatches) {
        await this.revokeRefreshSession(manager, row, "REFRESH_TOKEN_REUSE");
        await this.audit.logInTransaction(manager, {
          action: "access.denied",
          outcome: "DENIED",
          actorType: "GUEST",
          respondentId: row.respondent_id,
          targetType: "guest_refresh_token",
          targetId: row.session_id,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
        });
        return { status: "denied" as const };
      }

      if (
        row.session_revoked_at ||
        !row.respondent_active ||
        !row.device_active ||
        parseDate(row.token_expires_at) <= Date.now() ||
        parseDate(row.refresh_expires_at) <= Date.now()
      ) {
        await this.revokeRefreshSession(manager, row, "SESSION_EXPIRED_OR_INACTIVE");
        await this.audit.logInTransaction(manager, {
          action: "access.denied",
          outcome: "DENIED",
          actorType: "GUEST",
          respondentId: row.respondent_id,
          targetType: "guest_refresh_token",
          targetId: row.session_id,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
        });
        return { status: "denied" as const };
      }

      const refreshToken = randomBytes(32).toString("base64url");
      const nextHash = hashRefreshToken(refreshToken);
      const accessToken = await this.signAccessToken(
        row.respondent_id,
        row.device_id,
        row.session_id,
      );
      await manager.query(
        `UPDATE public.guest_refresh_tokens
            SET consumed_at = CURRENT_TIMESTAMP
          WHERE id = $1`,
        [row.token_id],
      );
      await manager.query(
        `INSERT INTO public.guest_refresh_tokens (session_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [row.session_id, nextHash, row.refresh_expires_at],
      );
      const updated: Array<{ id: string }> = await manager.query(
        `UPDATE public.guest_sessions
            SET refresh_token_hash = $2,
                last_refreshed_at = CURRENT_TIMESTAMP
          WHERE id = $1
            AND revoked_at IS NULL
            AND refresh_token_hash = $3
        RETURNING id`,
        [row.session_id, nextHash, presentedHash],
      );
      if (updated.length !== 1) {
        throw new Error("Guest refresh session changed during rotation.");
      }
      await this.audit.logInTransaction(manager, {
        action: "session.refreshed",
        outcome: "SUCCESS",
        actorType: "GUEST",
        respondentId: row.respondent_id,
        targetType: "guest_session",
        targetId: row.session_id,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      });
      return {
        status: "rotated" as const,
        tokens: {
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: ACCESS_TOKEN_TTL_SECONDS,
        },
      };
    });

    if (result.status === "denied") {
      throw new UnauthorizedException("Invalid or expired refresh token.");
    }
    return result.tokens;
  }

  async logout(
    claims: SelfRegisterClaims,
    metadata: RegisterRequestMetadata,
  ): Promise<{ message: string }> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE public.guest_sessions
            SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
                revoke_reason = COALESCE(revoke_reason, 'USER_LOGOUT')
          WHERE id = $1
            AND respondent_id = $2
            AND revoked_at IS NULL`,
        [claims.session_id, claims.sub],
      );
      await manager.query(
        `UPDATE public.guest_refresh_tokens
            SET consumed_at = COALESCE(consumed_at, CURRENT_TIMESTAMP)
          WHERE session_id = $1`,
        [claims.session_id],
      );
      await this.audit.logInTransaction(manager, {
        action: "session.revoked",
        outcome: "SUCCESS",
        actorType: "GUEST",
        respondentId: claims.sub,
        targetType: "guest_session",
        targetId: claims.session_id,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      });
    });
    return { message: "Signed out." };
  }

  async getSurvey(
    claims: SelfRegisterClaims,
  ): Promise<Record<string, unknown>> {
    const form = await this.getGuestForm();
    const rows: Array<{
      id: string;
      status: "DRAFT" | "SUBMITTED";
      idempotency_key: string;
    }> = await this.dataSource.query(
      `SELECT id, status, idempotency_key
         FROM public.guest_submissions
        WHERE respondent_id = $1 AND form_id = $2
        LIMIT 1`,
      [claims.sub, form.form_id],
    );
    const submission = rows[0];
    if (!submission) return { status: "not_started", form };

    const answerRows: Array<{ question_id: number; answer_value: unknown }> =
      await this.dataSource.query(
        `SELECT answer.question_id, answer.answer_value
           FROM public.guest_answers answer
           JOIN public.guest_submissions submission
             ON submission.id = answer.submission_id
          WHERE submission.id = $1
            AND submission.respondent_id = $2
            AND submission.form_id = $3
          ORDER BY answer.question_id`,
        [submission.id, claims.sub, form.form_id],
      );
    return {
      status: submission.status === "SUBMITTED" ? "submitted" : "draft",
      form,
      submission_id: submission.id,
      idempotency_key: submission.idempotency_key,
      answers: answerRows,
    };
  }

  async startSurvey(
    claims: SelfRegisterClaims,
  ): Promise<{ submission_id: string; idempotency_key: string; status: string }> {
    const form = await this.getGuestForm();
    return this.dataSource.transaction(async (manager) => {
      const existing: Array<{
        id: string;
        idempotency_key: string;
        status: "DRAFT" | "SUBMITTED";
      }> = await manager.query(
        `SELECT id, idempotency_key, status
           FROM public.guest_submissions
          WHERE form_id = $1 AND respondent_id = $2
          FOR UPDATE`,
        [form.form_id, claims.sub],
      );
      if (existing[0]?.status === "SUBMITTED") {
        throw new ConflictException("This survey has already been submitted.");
      }
      if (existing[0]) {
        return {
          submission_id: existing[0].id,
          idempotency_key: existing[0].idempotency_key,
          status: "draft",
        };
      }

      const key = randomUUID();
      const created: Array<{ id: string }> = await manager.query(
        `INSERT INTO public.guest_submissions
           (respondent_id, assignment_id, form_id, session_id, idempotency_key)
         VALUES ($1, NULL, $2, $3, $4)
         ON CONFLICT (form_id, respondent_id) DO NOTHING
         RETURNING id`,
        [claims.sub, form.form_id, claims.session_id, key],
      );
      let rowId = created[0]?.id;
      if (!rowId) {
        const concurrent: Array<{
          id: string;
          idempotency_key: string;
          status: "DRAFT" | "SUBMITTED";
        }> = await manager.query(
          `SELECT id, idempotency_key, status
             FROM public.guest_submissions
            WHERE form_id = $1 AND respondent_id = $2
            FOR UPDATE`,
          [form.form_id, claims.sub],
        );
        if (concurrent[0]?.status === "SUBMITTED") {
          throw new ConflictException("This survey has already been submitted.");
        }
        if (!concurrent[0]) throw new Error("Survey draft creation failed.");
        return {
          submission_id: concurrent[0].id,
          idempotency_key: concurrent[0].idempotency_key,
          status: "draft",
        };
      }
      await this.audit.logInTransaction(manager, {
        action: "survey.started",
        outcome: "SUCCESS",
        actorType: "GUEST",
        respondentId: claims.sub,
        targetType: "guest_submission",
        targetId: rowId,
      });
      return { submission_id: rowId, idempotency_key: key, status: "draft" };
    });
  }

  async saveAnswers(
    claims: SelfRegisterClaims,
    dto: SaveGuestAnswersDto,
    metadata: RegisterRequestMetadata,
  ): Promise<{ saved: number }> {
    const form = await this.getGuestForm();
    const ids = dto.answers.map((answer) => answer.question_id);
    if (new Set(ids).size !== ids.length) {
      throw new ConflictException("Each question may appear only once per save.");
    }

    return this.dataSource.transaction(async (manager) => {
      const submission = await this.lockDraft(
        manager,
        dto.submission_id,
        claims,
      );
      if (!submission || Number(submission.form_id) !== form.form_id) {
        throw new UnauthorizedException("Survey draft is unavailable.");
      }
      if (ids.length > 0) {
        const allowed: Array<{ id: number }> = await manager.query(
          `SELECT question.id
             FROM public.survey_questions question
             JOIN public.survey_sections section
               ON section.id = question.section_id
            WHERE section.form_id = $1
              AND question.id = ANY($2::int[])`,
          [form.form_id, ids],
        );
        if (allowed.length !== ids.length) {
          throw new ConflictException("An answer does not belong to this survey.");
        }
      }

      for (const answer of dto.answers) {
        await manager.query(
          `INSERT INTO public.guest_answers
             (submission_id, question_id, answer_value)
           VALUES ($1, $2, $3::jsonb)
           ON CONFLICT (submission_id, question_id)
           DO UPDATE SET answer_value = EXCLUDED.answer_value,
                         updated_at = CURRENT_TIMESTAMP`,
          [dto.submission_id, answer.question_id, JSON.stringify(answer.answer_value)],
        );
      }
      await this.audit.logInTransaction(manager, {
        action: "answer.saved",
        outcome: "SUCCESS",
        actorType: "GUEST",
        respondentId: claims.sub,
        targetType: "guest_submission",
        targetId: dto.submission_id,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        eventData: { answer_count: dto.answers.length },
      });
      return { saved: dto.answers.length };
    });
  }

  async submitSurvey(
    claims: SelfRegisterClaims,
    dto: SubmitGuestSurveyDto,
    metadata: RegisterRequestMetadata,
  ): Promise<{ status: "submitted" }> {
    return this.dataSource.transaction(async (manager) => {
      const rows: Array<{
        id: string;
        form_id: number;
        status: "DRAFT" | "SUBMITTED";
        idempotency_key: string;
      }> = await manager.query(
        `SELECT id, form_id, status, idempotency_key
           FROM public.guest_submissions
          WHERE id = $1
            AND respondent_id = $2
            AND session_id = $3
          FOR UPDATE`,
        [dto.submission_id, claims.sub, claims.session_id],
      );
      const submission = rows[0];
      if (!submission) {
        throw new UnauthorizedException("Survey draft is unavailable.");
      }
      if (submission.idempotency_key !== dto.idempotency_key) {
        throw new ConflictException("This submission key is invalid.");
      }
      if (submission.status === "SUBMITTED") {
        throw new ConflictException("This survey has already been submitted.");
      }

      await manager.query(
        `UPDATE public.guest_submissions
            SET status = 'SUBMITTED',
                submitted_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
            AND respondent_id = $2
            AND status = 'DRAFT'`,
        [dto.submission_id, claims.sub],
      );
      await this.audit.logInTransaction(manager, {
        action: "survey.submitted",
        outcome: "SUCCESS",
        actorType: "GUEST",
        respondentId: claims.sub,
        targetType: "guest_submission",
        targetId: dto.submission_id,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      });
      return { status: "submitted" as const };
    });
  }

  private async getGuestForm() {
    const form = await this.surveyFormService.getActiveForm();
    return {
      ...form,
      sections: form.sections.map((section) => ({
        ...section,
        questions: section.questions.map((question) =>
          question.answer_type === "PHOTO"
            ? { ...question, is_required: false }
            : question,
        ),
      })),
    };
  }

  private async lockDraft(
    manager: EntityManager,
    submissionId: string,
    claims: SelfRegisterClaims,
  ): Promise<{ form_id: number; status: string } | null> {
    const rows: Array<{ form_id: number; status: string }> = await manager.query(
      `SELECT form_id, status
         FROM public.guest_submissions
        WHERE id = $1
          AND respondent_id = $2
          AND session_id = $3
        FOR UPDATE`,
      [submissionId, claims.sub, claims.session_id],
    );
    if (!rows[0]) return null;
    if (rows[0].status !== "DRAFT") {
      throw new ConflictException("A submitted survey cannot be changed.");
    }
    return rows[0];
  }

  private async consumeRateLimit(
    manager: EntityManager,
    scope: string,
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<boolean> {
    const startMs = Math.floor(Date.now() / windowMs) * windowMs;
    const windowStart = new Date(startMs);
    const expiresAt = new Date(startMs + windowMs);
    const keyHash = createHmac("sha256", this.otpSecret)
      .update(`${scope}:${key}`, "utf8")
      .digest();
    const rows: Array<{ request_count: number }> = await manager.query(
      `INSERT INTO public.guest_rate_limits
         (scope, key_hash, window_start, request_count, expires_at)
       VALUES ($1, $2, $3, 1, $4)
       ON CONFLICT (scope, key_hash, window_start)
       DO UPDATE SET request_count = public.guest_rate_limits.request_count + 1,
                     expires_at = EXCLUDED.expires_at
       RETURNING request_count`,
      [scope, keyHash, windowStart, expiresAt],
    );
    return Number(rows[0]?.request_count ?? limit + 1) <= limit;
  }

  private async createGuestSession(
    manager: EntityManager,
    respondentId: string,
  ): Promise<{
    deviceId: string;
    sessionId: string;
    tokens: GuestTokenPair;
  }> {
    const deviceRows: Array<{ id: string }> = await manager.query(
      `INSERT INTO public.guest_devices (respondent_id, platform)
       VALUES ($1, 'WEB')
       RETURNING id`,
      [respondentId],
    );
    const deviceId = deviceRows[0]?.id;
    if (!deviceId) throw new Error("Guest device registration failed.");

    const refreshToken = randomBytes(32).toString("base64url");
    const refreshHash = hashRefreshToken(refreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const sessionRows: Array<{ id: string }> = await manager.query(
      `INSERT INTO public.guest_sessions
         (respondent_id, device_id, refresh_token_hash, refresh_expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [respondentId, deviceId, refreshHash, expiresAt],
    );
    const sessionId = sessionRows[0]?.id;
    if (!sessionId) throw new Error("Guest session creation failed.");

    await manager.query(
      `INSERT INTO public.guest_refresh_tokens
         (session_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [sessionId, refreshHash, expiresAt],
    );
    const accessToken = await this.signAccessToken(
      respondentId,
      deviceId,
      sessionId,
    );

    return {
      deviceId,
      sessionId,
      tokens: {
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
      },
    };
  }

  private async sendOtpEmail(email: string, code: string): Promise<void> {
    const host = process.env.SMTP_HOST;
    const from = process.env.SMTP_FROM;
    if (!host || !from) throw new Error("SMTP_HOST and SMTP_FROM are required.");

    const port = Number.parseInt(process.env.SMTP_PORT ?? "587", 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("SMTP_PORT must be a valid TCP port.");
    }
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === "true",
      auth: user && pass ? { user, pass } : undefined,
    });
    await transporter.sendMail({
      from,
      to: email,
      subject: "Your Punjab Industrial Survey verification code",
      text: `Your verification code is ${code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
    });
  }

  private async signAccessToken(
    respondentId: string,
    deviceId: string,
    sessionId: string,
  ): Promise<string> {
    return this.jwtService.signAsync(
      {
        sub: respondentId,
        device_id: deviceId,
        session_id: sessionId,
        scope: ["form:read", "submission:write"],
        typ: "guest",
      },
      {
        algorithm: "HS256",
        audience: AUDIENCE,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        issuer: ISSUER,
        secret: this.guestJwtSecret,
      },
    );
  }

  private async revokeRefreshSession(
    manager: EntityManager,
    row: RefreshRow,
    reason: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE public.guest_refresh_tokens
          SET consumed_at = COALESCE(consumed_at, CURRENT_TIMESTAMP)
        WHERE session_id = $1`,
      [row.session_id],
    );
    await manager.query(
      `UPDATE public.guest_sessions
          SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
              revoke_reason = COALESCE(revoke_reason, $2)
        WHERE id = $1`,
      [row.session_id, reason],
    );
    if (!row.session_revoked_at) {
      await this.audit.logInTransaction(manager, {
        action: "session.revoked",
        outcome: "SUCCESS",
        actorType: "GUEST",
        respondentId: row.respondent_id,
        targetType: "guest_session",
        targetId: row.session_id,
      });
    }
  }
}
