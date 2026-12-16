import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity({ name: 'survey_responses' })
export class SurveyResponse {
  /** UUID is client-generated before sync — enables idempotent retry */
  @PrimaryColumn('uuid')
  id: string;

  @Column({ length: 12, nullable: true, unique: true })
  response_code: string | null;

  @Column()
  form_id: number;

  @Column({ type: 'uuid' })
  unit_id: string;

  @Column({ type: 'uuid' })
  surveyor_id: string;

  @Column({ type: 'integer', nullable: true })
  district_id: number | null;

  @Column({ length: 100, nullable: true })
  device_id: string;

  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true })
  gps_lat: number;

  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true })
  gps_lng: number;

  @Column({ type: 'numeric', precision: 6, scale: 2, nullable: true })
  gps_accuracy_m: number;

  /** 'DRAFT' | 'PENDING_CONFIRMATION' | 'SUBMITTED' | 'CONFIRMED' | 'RETURNED' | 'REJECTED' */
  @Column({ length: 20, default: 'DRAFT' })
  status: string;

  @Column({ type: 'integer', default: 1 })
  revision: number;

  @Column({ type: 'text', nullable: true })
  rejection_reason: string | null;

  @Column({ type: 'uuid', nullable: true })
  rejected_by: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  rejected_at: Date | null;

  @Column({ type: 'uuid', nullable: true })
  assigned_supervisor_id: string | null;

  @Column({ type: 'char', length: 1, nullable: true })
  rejection_section_code: string | null;

  @Column({ type: 'jsonb', nullable: true })
  answers_snapshot: Array<{ question_id: number; answer_value: unknown }> | null;

  /** 'PENDING' | 'SYNCED' | 'FAILED' */
  @Column({ length: 20, default: 'PENDING' })
  sync_status: string;

  @Column({ type: 'timestamptz' })
  started_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completed_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  submitted_at: Date;

  @Column({ type: 'uuid', nullable: true })
  confirmed_by: string;

  @Column({ type: 'timestamptz', nullable: true })
  confirmed_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  synced_at: Date;

  @Column({ length: 20, nullable: true })
  app_version: string;
}
