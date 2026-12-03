import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "guest_devices" })
export class GuestDevice {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  respondent_id: string;

  @Column({ type: "jsonb" })
  public_jwk: Record<string, unknown>;

  @Column({ type: "bytea" })
  key_thumbprint: Buffer;

  @Column({ type: "varchar", length: 32 })
  platform: string;

  @Column({ type: "varchar", length: 32, nullable: true })
  app_version: string | null;

  @Column({ type: "varchar", length: 100, nullable: true })
  device_label: string | null;

  @Column({ default: true })
  is_active: boolean;

  @Column({ type: "boolean", default: false })
  flagged: boolean;

  @Column({ type: "timestamptz", nullable: true })
  flagged_at: Date | null;

  @CreateDateColumn({ type: "timestamptz" })
  registered_at: Date;

  @Column({ type: "timestamptz", nullable: true })
  revoked_at: Date | null;
}
