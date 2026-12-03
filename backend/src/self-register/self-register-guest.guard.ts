import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import {
  SELF_REGISTER_SCOPE_KEY,
  SelfRegisterScope,
} from "./self-register-scope.decorator";
import { SelfRegisterAuditService } from "./self-register-audit.service";

const ISSUER = "punjab-self-register";
const AUDIENCE = "punjab-self-register-api";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SelfRegisterClaims {
  sub: string;
  device_id: string;
  session_id: string;
  scope: SelfRegisterScope[];
  typ: "guest";
  exp: number;
}

@Injectable()
export class SelfRegisterGuestGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: SelfRegisterAuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers.authorization;
    const token =
      typeof header === "string" && header.startsWith("Bearer ")
        ? header.slice(7)
        : "";

    let claims: SelfRegisterClaims;
    try {
      if (!token || token.length > 8192) throw new Error("Missing token");
      claims = await this.jwtService.verifyAsync<SelfRegisterClaims>(token, {
        algorithms: ["HS256"],
        audience: AUDIENCE,
        issuer: ISSUER,
        secret: process.env.GUEST_JWT_SECRET,
      });
    } catch {
      await this.audit.log({
        action: "access.denied",
        outcome: "DENIED",
        actorType: "anonymous",
        targetType: "guest_session",
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
      });
      throw new UnauthorizedException("Invalid or expired guest session.");
    }

    if (
      claims.typ !== "guest" ||
      !UUID_PATTERN.test(claims.sub) ||
      !UUID_PATTERN.test(claims.device_id) ||
      !UUID_PATTERN.test(claims.session_id) ||
      !Array.isArray(claims.scope) ||
      claims.scope.length === 0 ||
      !claims.scope.every((scope) =>
        scope === "form:read" || scope === "submission:write",
      ) ||
      new Set(claims.scope).size !== claims.scope.length
    ) {
      await this.audit.log({
        action: "access.denied",
        outcome: "DENIED",
        actorType: "anonymous",
        targetType: "guest_session",
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
      });
      throw new UnauthorizedException("Invalid or expired guest session.");
    }

    const active: Array<{ id: string }> = await this.dataSource.query(
      `SELECT session.id
         FROM public.guest_sessions session
         JOIN public.respondents respondent
           ON respondent.id = session.respondent_id
         JOIN public.guest_devices device
           ON device.id = session.device_id
          AND device.respondent_id = session.respondent_id
        WHERE session.id = $1
          AND session.respondent_id = $2
          AND session.device_id = $3
          AND session.revoked_at IS NULL
          AND session.refresh_expires_at > CURRENT_TIMESTAMP
          AND respondent.is_active = true
          AND device.is_active = true`,
      [claims.session_id, claims.sub, claims.device_id],
    );

    if (active.length !== 1) {
      await this.audit.log({
        action: "access.denied",
        outcome: "DENIED",
        actorType: "GUEST",
        respondentId: claims.sub,
        targetType: "guest_session",
        targetId: claims.session_id,
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
      });
      throw new UnauthorizedException("Invalid or expired guest session.");
    }

    const requiredScope = this.reflector.getAllAndOverride<SelfRegisterScope>(
      SELF_REGISTER_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredScope && !claims.scope.includes(requiredScope)) {
      await this.audit.log({
        action: "access.denied",
        outcome: "DENIED",
        actorType: "GUEST",
        respondentId: claims.sub,
        targetType: "guest_session",
        targetId: claims.session_id,
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
        eventData: { required_scope: requiredScope },
      });
      throw new UnauthorizedException("Invalid or expired guest session.");
    }

    request.guest = claims;
    return true;
  }
}
