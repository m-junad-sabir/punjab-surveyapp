import { DataSource } from 'typeorm';
import { SurveyResponseService } from './survey-response.service';
import { IndustrialUnitService } from './industrial-unit.service';

describe('SurveyResponseService.listApprovedForSurveyor', () => {
  let query: jest.Mock;
  let service: SurveyResponseService;

  beforeEach(() => {
    query = jest.fn()
      .mockResolvedValueOnce([{ count: 21 }])
      .mockResolvedValueOnce([{ response_id: 'r1' }]);
    service = new SurveyResponseService({ query } as unknown as DataSource);
  });

  it('returns 10 per page, scoped to the user, newest approval first', async () => {
    const result = await service.listApprovedForSurveyor('user-1', '3');

    expect(result).toEqual({ items: [{ response_id: 'r1' }], page: 3, page_size: 10, total: 21, total_pages: 3 });
    const [sql, params] = query.mock.calls[1];
    expect(params).toEqual(['user-1', 10, 20]);
    expect(sql).toContain('sr.surveyor_id = $1');
    expect(sql).toMatch(/ORDER BY COALESCE\(sr\.confirmed_at, log\.acted_at\) DESC NULLS LAST, sr\.id DESC/);
    expect(query.mock.calls[0][1]).toEqual(['user-1']);
  });

  it.each([undefined, '0', '-2', 'abc'])('falls back to page 1 for %p', async (page) => {
    const result = await service.listApprovedForSurveyor('user-1', page);
    expect(result.page).toBe(1);
    expect(query.mock.calls[1][1]).toEqual(['user-1', 10, 0]);
  });
});

describe('IndustrialUnitService decisions update awaiting responses', () => {
  it('marks the unit responses awaiting review when no response_id is given', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const unitRepo = { findOne: jest.fn().mockResolvedValue({ id: 'u1', name: 'Unit' }), update: jest.fn() };
    const service = new IndustrialUnitService(unitRepo as any, { query } as unknown as DataSource);

    await service.approveUnit('u1', 'sup-1');

    const update = query.mock.calls.find(([sql]) => sql.includes('UPDATE survey_responses'));
    expect(update?.[0]).toContain("status = 'PENDING_CONFIRMATION'");
    expect(update?.[1]).toEqual(['CONFIRMED', 'sup-1', 'u1']);
  });
});
