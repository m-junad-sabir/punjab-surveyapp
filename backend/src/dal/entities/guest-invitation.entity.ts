import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "guest_invitations" })
export class GuestInvitation {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  assignment_id: string;

  @Column({ type: "uuid" })
  respondent_id: string;

  @Column({ type: "bytea", unique: true })
  token_hash: Buffer;

  @CreateDateColumn({ type: "timestamptz" })
  created_at: Date;

  @Column({ type: "timestamptz" })
  expires_at: Date;

  @Column({ type: "timestamptz", nullable: true })
  consumed_at: Date | null;

  @Column({ type: "uuid", nullable: true })
  consumed_device_id: string | null;

  @Column({ type: "timestamptz", nullable: true })
  revoked_at: Date | null;

  @Column({ type: "uuid", nullable: true })
  created_by: string | null;
}
