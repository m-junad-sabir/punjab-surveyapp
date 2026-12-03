import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "guest_submissions" })
export class GuestSubmission {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  respondent_id: string;

  @Column({ type: "uuid", nullable: true })
  assignment_id: string | null;

  @Column({ type: "integer" })
  form_id: number;

  @Column({ type: "uuid" })
  session_id: string;

  @Column({ type: "varchar", length: 128, unique: true })
  idempotency_key: string;

  @Column({ type: "varchar", length: 12, default: "DRAFT" })
  status: "DRAFT" | "SUBMITTED";

  @CreateDateColumn({ type: "timestamptz" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamptz" })
  updated_at: Date;

  @Column({ type: "timestamptz", nullable: true })
  submitted_at: Date | null;
}
