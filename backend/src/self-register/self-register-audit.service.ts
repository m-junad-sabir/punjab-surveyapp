import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";

export type SelfRegisterAuditOutcome = "SUCCESS" | "DENIED";
export type SelfRegisterActorType = "anonymous" | "GUEST" | "SYSTEM";

export interface SelfRegisterAuditEvent {
  action: string;
  outcome: SelfRegisterAuditOutcome;
  actorType: SelfRegisterActorType;
  respondentId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  eventData?: Record<string, unknown>;
}

@Injectable()
export class SelfRegisterAuditService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async log(event: SelfRegisterAuditEvent): Promise<void> {
    await this.dataSource.transaction((manager) =>
      this.logInTransaction(manager, event),
    );
  }

  async logInTransaction(
    manager: EntityManager,
    event: SelfRegisterAuditEvent,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO public.audit_logs
         (event_code, action, outcome, actor_type, actor_id, respondent_id,
          target_type, target_id, ip_address, user_agent, event_data)
       VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [
        event.action,
        event.outcome,
        event.actorType,
        event.actorType === "GUEST" ? event.respondentId ?? null : null,
        event.respondentId ?? null,
        event.targetType ?? null,
        event.targetId ?? null,
        event.ipAddress ?? null,
        event.userAgent?.slice(0, 512) ?? null,
        JSON.stringify(event.eventData ?? {}),
      ],
    );
  }
}
