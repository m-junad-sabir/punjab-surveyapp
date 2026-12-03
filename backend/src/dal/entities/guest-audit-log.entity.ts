import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "audit_logs" })
export class GuestAuditLog {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar", length: 80 })
  event_code: string;

  @Column({ type: "varchar", length: 80 })
  action: string;

  @Column({ type: "varchar", length: 10 })
  outcome: "SUCCESS" | "DENIED";

  @Column({ type: "varchar", length: 12 })
  actor_type: "GUEST" | "STAFF" | "SYSTEM" | "ANONYMOUS" | "anonymous";

  @Column({ type: "varchar", length: 254, nullable: true })
  masked_identifier: string | null;

  @Column({ type: "uuid", nullable: true })
  actor_id: string | null;

  @Column({ type: "uuid", nullable: true })
  respondent_id: string | null;

  @Column({ type: "varchar", length: 80, nullable: true })
  org_code: string | null;

  @Column({ type: "uuid", nullable: true })
  device_id: string | null;

  @Column({ type: "uuid", nullable: true })
  session_id: string | null;

  @Column({ type: "uuid", nullable: true })
  actor_user_id: string | null;

  @Column({ type: "varchar", length: 60, nullable: true })
  target_type: string | null;

  @Column({ type: "varchar", length: 120, nullable: true })
  target_id: string | null;

  @Column({ type: "varchar", length: 100, nullable: true })
  request_id: string | null;

  @Column({ type: "inet", nullable: true })
  ip_address: string | null;

  @Column({ type: "varchar", length: 512, nullable: true })
  user_agent: string | null;

  @Column({ type: "jsonb", default: () => "'{}'::jsonb" })
  event_data: Record<string, unknown>;

  @Column({ type: "bytea", insert: false, update: false, nullable: true })
  prev_hash: Buffer | null;

  @Column({ type: "bytea", insert: false, update: false })
  row_hash: Buffer;

  @CreateDateColumn({ type: "timestamptz" })
  created_at: Date;

  @Column({ type: "timestamptz" })
  occurred_at: Date;
}
