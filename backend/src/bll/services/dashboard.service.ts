import { BadRequestException, Injectable, MessageEvent } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Observable } from 'rxjs';
import { DistrictScopeUser, scopeByDistricts } from '../../common/utils/district-scope';

export const DASHBOARD_STATUSES = ['DRAFT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'RETURNED', 'REJECTED'] as const;
export const DEFAULT_SURVEY_PERIOD = { start: '2026-06-01', end: '2027-04-30' };
export const EXPORT_LIMIT = 10_000;
const MAX_PAGE_SIZE = 100;
const STREAM_POLL_MS = 10_000;
const STREAM_HEARTBEAT_MS = 25_000;

// SUBMITTED is a legacy synonym of PENDING_CONFIRMATION.
const STATUS_SQL = `CASE WHEN sr.status = 'SUBMITTED' THEN 'PENDING_CONFIRMATION' ELSE sr.status END`;
const ACTIVITY_SQL = 'GREATEST(sr.started_at, sr.submitted_at, sr.synced_at, sr.confirmed_at, sr.rejected_at)';
const RESPONSE_DISTRICT_SQL = 'COALESCE(sr.district_id, unit.district_id)';

export interface SurveyFilters {
  division_id: number | null;
  district_id: number | null;
  status: string | null;
  search: string | null;
  from: string | null;
  to: string | null;
}

function optionalId(value: unknown, name: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new BadRequestException(`${name} must be a positive integer.`);
  return parsed;
}

function optionalDate(value: unknown, name: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
    throw new BadRequestException(`${name} must be a YYYY-MM-DD date.`);
  }
  return text;
}

export function parseSurveyFilters(query: Record<string, unknown> = {}): SurveyFilters {
  const status = query.status ? String(query.status).toUpperCase() : null;
  if (status && !(DASHBOARD_STATUSES as readonly string[]).includes(status)) {
    throw new BadRequestException(`status must be one of ${DASHBOARD_STATUSES.join(', ')}.`);
  }
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  return {
    division_id: optionalId(query.division_id, 'division_id'),
    district_id: optionalId(query.district_id, 'district_id'),
    status,
    search: search || null,
    from: optionalDate(query.from, 'from'),
    to: optionalDate(query.to, 'to'),
  };
}

/** Collects positional parameters so scope and filter fragments can be composed safely. */
class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
  scope(user: DistrictScopeUser, districtExpression: string): string {
    const scope = scopeByDistricts(user, districtExpression, this.values.length + 1);
    this.values.push(...scope.parameters);
    return scope.where;
  }
}

function scopedDistrictsCte(params: Params, user: DistrictScopeUser, divisionId: number | null): string {
  const where = params.scope(user, 'district.id');
  const division = params.add(divisionId);
  return `scoped AS (
    SELECT district.id, district.name, division.id AS division_id, division.name AS division_name
      FROM districts district
      JOIN divisions division ON division.id = district.division_id
     WHERE ${where} AND (${division}::int IS NULL OR division.id = ${division}::int)
  )`;
}

@Injectable()
export class DashboardService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async summary(user: DistrictScopeUser, divisionId: number | null) {
    const [districts, enumerators, monthly, operations, period] = await Promise.all([
      this.districtStats(user, divisionId),
      this.enumeratorStats(user, divisionId),
      this.monthlyConfirmed(user, divisionId),
      this.operationStatus(user, divisionId),
      this.surveyPeriod(),
    ]);
    return {
      generated_at: new Date().toISOString(),
      survey_period: period,
      districts,
      enumerators,
      monthly,
      operation_status: operations,
    };
  }

  private districtStats(user: DistrictScopeUser, divisionId: number | null) {
    const params = new Params();
    return this.dataSource.query(
      `WITH ${scopedDistrictsCte(params, user, divisionId)},
       responses AS (
         SELECT ${RESPONSE_DISTRICT_SQL} AS district_id, sr.status, sr.surveyor_id, ${ACTIVITY_SQL} AS activity_at
           FROM survey_responses sr
           JOIN industrial_units unit ON unit.id = sr.unit_id
       )
       SELECT s.id AS district_id, s.name AS district_name, s.division_id, s.division_name,
              COALESCE(u.registered, 0) AS registered_units,
              COALESCE(r.confirmed, 0) AS confirmed,
              COALESCE(r.pending_review, 0) AS pending_review,
              COALESCE(r.in_progress, 0) AS in_progress,
              COALESCE(r.rejected, 0) AS rejected,
              COALESCE(a.surveyors, 0) AS surveyors,
              COALESCE(r.active_surveyors, 0) AS active_surveyors
         FROM scoped s
         LEFT JOIN (SELECT district_id, COUNT(*)::int AS registered
                      FROM industrial_units GROUP BY district_id) u ON u.district_id = s.id
         LEFT JOIN (SELECT district_id,
                           COUNT(*) FILTER (WHERE status = 'CONFIRMED')::int AS confirmed,
                           COUNT(*) FILTER (WHERE status IN ('PENDING_CONFIRMATION', 'SUBMITTED'))::int AS pending_review,
                           COUNT(*) FILTER (WHERE status IN ('DRAFT', 'RETURNED'))::int AS in_progress,
                           COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected,
                           COUNT(DISTINCT surveyor_id) FILTER (WHERE activity_at >= now() - interval '7 days')::int AS active_surveyors
                      FROM responses GROUP BY district_id) r ON r.district_id = s.id
         LEFT JOIN (SELECT district_id, COUNT(DISTINCT user_id)::int AS surveyors
                      FROM user_district_assignments
                     WHERE is_active AND assignment_role = 'SURVEYOR'
                     GROUP BY district_id) a ON a.district_id = s.id
        ORDER BY s.division_name, s.name`,
      params.values,
    );
  }

  /** Distinct people, so a surveyor assigned to two districts counts once. */
  private async enumeratorStats(user: DistrictScopeUser, divisionId: number | null) {
    const params = new Params();
    const cte = scopedDistrictsCte(params, user, divisionId);
    const isAdmin = params.add(user.role_code === 'ADMIN');
    const rows: Array<{ assigned: number; active: number; unassigned: number }> = await this.dataSource.query(
      `WITH ${cte},
       assigned AS (
         SELECT DISTINCT assignment.user_id
           FROM user_district_assignments assignment
           JOIN scoped s ON s.id = assignment.district_id
          WHERE assignment.is_active AND assignment.assignment_role = 'SURVEYOR'
       ),
       active AS (
         SELECT DISTINCT sr.surveyor_id
           FROM survey_responses sr
           JOIN industrial_units unit ON unit.id = sr.unit_id
           JOIN scoped s ON s.id = ${RESPONSE_DISTRICT_SQL}
          WHERE ${ACTIVITY_SQL} >= now() - interval '7 days'
       )
       SELECT (SELECT COUNT(*)::int FROM assigned) AS assigned,
              (SELECT COUNT(*)::int FROM assigned WHERE user_id IN (SELECT surveyor_id FROM active)) AS active,
              CASE WHEN ${isAdmin}::boolean THEN (
                SELECT COUNT(*)::int FROM users person JOIN roles role ON role.id = person.role_id
                 WHERE person.is_active AND role.code = 'SURVEYOR'
                   AND NOT EXISTS (SELECT 1 FROM user_district_assignments x WHERE x.user_id = person.id AND x.is_active)
              ) ELSE 0 END AS unassigned`,
      params.values,
    );
    return rows[0] ?? { assigned: 0, active: 0, unassigned: 0 };
  }

  private monthlyConfirmed(user: DistrictScopeUser, divisionId: number | null) {
    const params = new Params();
    return this.dataSource.query(
      `WITH ${scopedDistrictsCte(params, user, divisionId)},
       months AS (
         SELECT generate_series(
           date_trunc('month', now() AT TIME ZONE 'Asia/Karachi') - interval '5 months',
           date_trunc('month', now() AT TIME ZONE 'Asia/Karachi'),
           interval '1 month') AS month
       ),
       confirmed AS (
         SELECT date_trunc('month', sr.confirmed_at AT TIME ZONE 'Asia/Karachi') AS month
           FROM survey_responses sr
           JOIN industrial_units unit ON unit.id = sr.unit_id
           JOIN scoped s ON s.id = ${RESPONSE_DISTRICT_SQL}
          WHERE sr.status = 'CONFIRMED' AND sr.confirmed_at IS NOT NULL
       )
       SELECT to_char(m.month, 'YYYY-MM') AS month, COUNT(c.month)::int AS confirmed
         FROM months m
         LEFT JOIN confirmed c ON c.month = m.month
        GROUP BY m.month
        ORDER BY m.month`,
      params.values,
    );
  }

  private async operationStatus(user: DistrictScopeUser, divisionId: number | null) {
    const params = new Params();
    const rows: Array<{ code: string; count: number }> = await this.dataSource.query(
      `WITH ${scopedDistrictsCte(params, user, divisionId)}
       SELECT operation.code, COUNT(*)::int AS count
         FROM survey_responses sr
         JOIN industrial_units unit ON unit.id = sr.unit_id
         JOIN scoped s ON s.id = ${RESPONSE_DISTRICT_SQL}
         JOIN sec_b_operations op ON op.response_id = sr.id
         JOIN lookup_values operation ON operation.id = op.operation_status_id
        WHERE sr.status <> 'REJECTED'
        GROUP BY operation.code`,
      params.values,
    );
    return Object.fromEntries(rows.map((row) => [row.code, row.count]));
  }

  private async surveyPeriod(): Promise<{ start: string; end: string }> {
    const rows: Array<{ value: unknown }> = await this.dataSource.query(
      `SELECT value FROM system_settings WHERE key = 'survey_period'`,
    );
    const value = rows[0]?.value as { start?: unknown; end?: unknown } | undefined;
    const valid = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    return value && valid(value.start) && valid(value.end)
      ? { start: value.start as string, end: value.end as string }
      : DEFAULT_SURVEY_PERIOD;
  }

  private surveyQuery(user: DistrictScopeUser, filters: SurveyFilters) {
    const params = new Params();
    const conditions = [params.scope(user, 'district.id')];
    if (filters.division_id) conditions.push(`division.id = ${params.add(filters.division_id)}`);
    if (filters.district_id) conditions.push(`district.id = ${params.add(filters.district_id)}`);
    if (filters.status) conditions.push(`${STATUS_SQL} = ${params.add(filters.status)}`);
    if (filters.from) conditions.push(`(${ACTIVITY_SQL} AT TIME ZONE 'Asia/Karachi')::date >= ${params.add(filters.from)}::date`);
    if (filters.to) conditions.push(`(${ACTIVITY_SQL} AT TIME ZONE 'Asia/Karachi')::date <= ${params.add(filters.to)}::date`);
    if (filters.search) {
      const term = params.add(`%${filters.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      conditions.push(`(unit.name ILIKE ${term} OR sr.response_code ILIKE ${term} OR unit.unit_code ILIKE ${term}
        OR surveyor.full_name ILIKE ${term} OR district.name ILIKE ${term} OR unit.tehsil_name ILIKE ${term})`);
    }
    const from = `
      FROM survey_responses sr
      JOIN industrial_units unit ON unit.id = sr.unit_id
      LEFT JOIN districts district ON district.id = ${RESPONSE_DISTRICT_SQL}
      LEFT JOIN divisions division ON division.id = district.division_id
      LEFT JOIN users surveyor ON surveyor.id = sr.surveyor_id
      LEFT JOIN sec_b_operations op ON op.response_id = sr.id
      LEFT JOIN lookup_values operation ON operation.id = op.operation_status_id
      WHERE ${conditions.join(' AND ')}`;
    return { params, from };
  }

  private surveyRows(from: string, params: Params, limit: number, offset: number) {
    const limitParam = params.add(limit);
    const offsetParam = params.add(offset);
    return this.dataSource.query(
      `SELECT sr.id, sr.response_code, sr.unit_id, unit.unit_code, unit.name AS unit_name,
              COALESCE(division.name, unit.division_name) AS division_name,
              COALESCE(district.name, unit.district_name) AS district_name,
              unit.tehsil_name, surveyor.full_name AS surveyor_name,
              ${STATUS_SQL} AS status, sr.revision, sr.rejection_reason,
              sr.submitted_at, sr.confirmed_at, ${ACTIVITY_SQL} AS last_activity_at,
              operation.code AS operation_status
         ${from}
        ORDER BY ${ACTIVITY_SQL} DESC NULLS LAST, sr.id
        LIMIT ${limitParam} OFFSET ${offsetParam}`,
      params.values,
    );
  }

  async surveys(user: DistrictScopeUser, filters: SurveyFilters, pageValue?: string, limitValue?: string) {
    const page = Math.max(1, Number.parseInt(pageValue ?? '1', 10) || 1);
    const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.parseInt(limitValue ?? '12', 10) || 12));
    const { params, from } = this.surveyQuery(user, filters);
    const countRows: Array<{ total: number }> = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total ${from}`,
      [...params.values],
    );
    const items = await this.surveyRows(from, params, limit, (page - 1) * limit);
    return { items, total: countRows[0]?.total ?? 0, page, limit };
  }

  async exportSurveys(user: DistrictScopeUser, filters: SurveyFilters) {
    const { params, from } = this.surveyQuery(user, filters);
    const items = await this.surveyRows(from, params, EXPORT_LIMIT + 1, 0);
    return { items: items.slice(0, EXPORT_LIMIT), truncated: items.length > EXPORT_LIMIT };
  }

  /**
   * SSE "something changed" signal. It carries no data, so it can use a cheap
   * global signature; clients then re-fetch through their scoped endpoints.
   */
  stream(): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      let signature: string | null = null;
      let eventId = 0;
      let closed = false;
      const poll = async () => {
        try {
          const rows: Array<{ signature: string }> = await this.dataSource.query(
            `SELECT concat_ws('|',
               (SELECT COUNT(*) FROM survey_responses sr),
               (SELECT MAX(${ACTIVITY_SQL}) FROM survey_responses sr),
               (SELECT COUNT(*) FROM industrial_units),
               (SELECT MAX(updated_at) FROM industrial_units)) AS signature`,
          );
          const next = rows[0]?.signature ?? '';
          if (closed) return;
          if (signature !== null && next !== signature) {
            subscriber.next({ id: String(++eventId), type: 'changed', data: { at: new Date().toISOString() } });
          }
          signature = next;
        } catch {
          // Keep the stream open; the next poll retries.
        }
      };
      subscriber.next({ type: 'ready', data: {} });
      void poll();
      const pollTimer = setInterval(() => void poll(), STREAM_POLL_MS);
      const heartbeat = setInterval(() => subscriber.next({ type: 'ping', data: {} }), STREAM_HEARTBEAT_MS);
      return () => {
        closed = true;
        clearInterval(pollTimer);
        clearInterval(heartbeat);
      };
    });
  }
}
