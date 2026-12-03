import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "guest_sessions" })
export class GuestSession {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  respondent_id: string;

  @Column({ type: "uuid" })
  device_id: string;

  @Column({ type: "bytea", unique: true })
  refresh_token_hash: Buffer;

  @CreateDateColumn({ type: "timestamptz" })
  created_at: Date;

  @Column({ type: "timestamptz" })
  refresh_expires_at: Date;

  @Column({ type: "timestamptz", nullable: true })
  last_refreshed_at: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  revoked_at: Date | null;

  @Column({ type: "varchar", length: 80, nullable: true })
  revoke_reason: string | null;
}
