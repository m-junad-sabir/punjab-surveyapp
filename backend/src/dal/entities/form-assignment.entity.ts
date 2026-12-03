import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "form_assignments" })
export class FormAssignment {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  respondent_id: string;

  @Column({ type: "integer" })
  form_id: number;

  @Column({ type: "varchar", length: 10, default: "ACTIVE" })
  status: "ACTIVE" | "REVOKED";

  @Column({ type: "uuid", nullable: true })
  assigned_by: string | null;

  @CreateDateColumn({ type: "timestamptz" })
  assigned_at: Date;

  @Column({ type: "timestamptz", nullable: true })
  revoked_at: Date | null;
}
