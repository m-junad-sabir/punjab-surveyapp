import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export const APPROVED_PAGE_SIZE = 10;

export interface ApprovedSurveyItem {
  response_id: string;
  unit_id: string;
  unit_name: string;
  unit_code: string | null;
  district_name: string | null;
  submitted_at: string | null;
  approved_at: string | null;
}

export interface ApprovedSurveyPage {
  items: ApprovedSurveyItem[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

// Approval was historically recorded only on the unit, so a response counts as
// approved when it was confirmed directly or its unit was confirmed while it awaited review.
const APPROVED_FROM = `
  FROM survey_responses sr
  JOIN industrial_units iu ON iu.id = sr.unit_id
  LEFT JOIN LATERAL (
    SELECT l.acted_at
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

  async listApprovedForSurveyor(surveyorId: string, rawPage?: unknown): Promise<ApprovedSurveyPage> {
    const parsed = Number.parseInt(String(rawPage ?? '1'), 10);
    const page = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;

    const [{ count }] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS count ${APPROVED_FROM}`,
      [surveyorId],
    );
    const total = Number(count) || 0;

    const items: ApprovedSurveyItem[] = await this.dataSource.query(
      `SELECT sr.id AS response_id, sr.unit_id, iu.name AS unit_name, iu.unit_code,
              iu.district_name, sr.submitted_at,
              COALESCE(sr.confirmed_at, log.acted_at) AS approved_at
       ${APPROVED_FROM}
       ORDER BY COALESCE(sr.confirmed_at, log.acted_at) DESC NULLS LAST, sr.id DESC
       LIMIT $2 OFFSET $3`,
      [surveyorId, APPROVED_PAGE_SIZE, (page - 1) * APPROVED_PAGE_SIZE],
    );

    return {
      items,
      page,
      page_size: APPROVED_PAGE_SIZE,
      total,
      total_pages: Math.ceil(total / APPROVED_PAGE_SIZE),
    };
  }
}
