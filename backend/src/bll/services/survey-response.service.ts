import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export const APPROVED_PAGE_SIZE = 10;

export interface ApprovedSurveyItem {
  id: string;
  response_code: string | null;
  unit_code: string | null;
  unit_name: string;
  district_name: string | null;
  status: 'CONFIRMED';
  submitted_at: string | null;
  confirmed_at: string | null;
  last_remarks: string | null;
}

export interface SurveyCounts {
  approved: number;
  awaiting_review: number;
  returned: number;
}

export interface ApprovedSurveyPage {
  items: ApprovedSurveyItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  counts: SurveyCounts;
}

export interface ReturnedSurveyItem {
  response_id: string;
  unit_id: string;
  unit_name: string;
  response_code: string | null;
  unit_code: string | null;
  revision: number;
  rejection_reason: string;
  rejected_by_name: string | null;
  rejected_at: string | null;
  rejection_section_code: string | null;
}

// Include unit approval-log data for older responses that were not updated by the review action.
const APPROVED_FROM = `
  FROM survey_responses sr
  JOIN industrial_units iu ON iu.id = sr.unit_id
  LEFT JOIN LATERAL (
    SELECT l.acted_at, l.remarks
      FROM unit_approval_log l
     WHERE l.unit_id = sr.unit_id
       AND l.action = 'CONFIRMED'
       AND (l.response_id IS NULL OR l.response_id = sr.id)
     ORDER BY l.acted_at DESC
     LIMIT 1
  ) log ON true
 WHERE sr.surveyor_id = $1
   AND (sr.status = 'CONFIRMED'
        OR (iu.approval_status = 'CONFIRMED' AND sr.status = 'PENDING_CONFIRMATION'))`;

@Injectable()
export class SurveyResponseService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listReturnedForSurveyor(surveyorId: string): Promise<ReturnedSurveyItem[]> {
    return this.dataSource.query(
      `SELECT sr.id AS response_id, sr.unit_id, iu.name AS unit_name, sr.revision,
              sr.response_code, iu.unit_code,
              sr.rejection_reason, u.full_name AS rejected_by_name,
              sr.rejected_at, sr.rejection_section_code
         FROM survey_responses sr
         JOIN industrial_units iu ON iu.id = sr.unit_id
         LEFT JOIN users u ON u.id = sr.rejected_by
        WHERE sr.surveyor_id = $1 AND sr.status = 'REJECTED'
        ORDER BY sr.rejected_at DESC NULLS LAST, sr.id DESC`,
      [surveyorId],
    );
  }

  async listApprovedForSurveyor(surveyorId: string, rawPage?: unknown): Promise<ApprovedSurveyPage> {
    const parsed = Number.parseInt(String(rawPage ?? '1'), 10);
    const page = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;

    const [countsRow] = await this.dataSource.query(
      `SELECT
         COUNT(*) FILTER (
           WHERE sr.status = 'CONFIRMED'
              OR (iu.approval_status = 'CONFIRMED' AND sr.status = 'PENDING_CONFIRMATION')
         )::int AS approved,
         COUNT(*) FILTER (
           WHERE sr.status IN ('PENDING_CONFIRMATION', 'SUBMITTED')
             AND iu.approval_status <> 'CONFIRMED'
         )::int AS awaiting_review,
         COUNT(*) FILTER (WHERE sr.status IN ('RETURNED', 'REJECTED'))::int AS returned
         FROM survey_responses sr
         JOIN industrial_units iu ON iu.id = sr.unit_id
        WHERE sr.surveyor_id = $1`,
      [surveyorId],
    );
    const counts: SurveyCounts = {
      approved: Number(countsRow?.approved) || 0,
      awaiting_review: Number(countsRow?.awaiting_review) || 0,
      returned: Number(countsRow?.returned) || 0,
    };

    const items: ApprovedSurveyItem[] = await this.dataSource.query(
      `SELECT sr.id, sr.response_code, iu.unit_code, iu.name AS unit_name,
              iu.district_name, 'CONFIRMED'::varchar AS status, sr.submitted_at,
              COALESCE(sr.confirmed_at, log.acted_at) AS confirmed_at,
              log.remarks AS last_remarks
       ${APPROVED_FROM}
       ORDER BY sr.confirmed_at DESC NULLS LAST, sr.id DESC
       LIMIT $2 OFFSET $3`,
      [surveyorId, APPROVED_PAGE_SIZE, (page - 1) * APPROVED_PAGE_SIZE],
    );

    return {
      items,
      page,
      pageSize: APPROVED_PAGE_SIZE,
      total: counts.approved,
      totalPages: Math.ceil(counts.approved / APPROVED_PAGE_SIZE),
      counts,
    };
  }
}
