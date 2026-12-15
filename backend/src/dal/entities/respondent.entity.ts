import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "respondents" })
export class Respondent {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", nullable: true })
  organization_id: string | null;

  @Column({ type: "varchar", length: 80, nullable: true })
  org_code: string | null;

  @Column({ type: "varchar", length: 120, nullable: true })
  display_name: string | null;

  @Column({ type: "varchar", length: 254, nullable: true })
  email: string | null;

  @Column({ type: "text", nullable: true })
  email_encrypted: string | null;

  @Column({ type: "text", nullable: true })
  email_hash: string | null;

  @Column({ type: "varchar", length: 16, nullable: true })
  phone_e164: string | null;

  @Column({ type: "text", nullable: true })
  phone_encrypted: string | null;

  @Column({ type: "text", nullable: true })
  phone_hash: string | null;

  @Column({ type: "varchar", length: 160, nullable: true })
  business_name: string | null;

  @Column({ type: "varchar", length: 80, nullable: true })
  membership_number: string | null;

  @Column({ type: "varchar", length: 20, default: "unverified" })
  membership_status: "unverified" | "verified";

  @Column({ type: "timestamptz", nullable: true })
  email_verified_at: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  phone_verified_at: Date | null;

  @Column({ default: true })
  is_active: boolean;

  @Column({ type: "uuid", nullable: true })
  created_by: string | null;

  @CreateDateColumn({ type: "timestamptz" })
  created_at: Date;

  @Column({ type: "timestamptz", nullable: true })
  revoked_at: Date | null;
}
