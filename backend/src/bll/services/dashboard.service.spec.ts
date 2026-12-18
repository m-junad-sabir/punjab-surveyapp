import { BadRequestException } from '@nestjs/common';
import { DashboardService, parseSurveyFilters } from './dashboard.service';

describe('parseSurveyFilters', () => {
  it('normalizes valid filters and rejects unsafe values', () => {
    expect(parseSurveyFilters({ status: 'confirmed', division_id: '3', search: '  steel ', from: '2026-11-01' }))
      .toEqual({ division_id: 3, district_id: null, status: 'CONFIRMED', search: 'steel', from: '2026-11-01', to: null });
    expect(() => parseSurveyFilters({ status: 'DELETED' })).toThrow(BadRequestException);
    expect(() => parseSurveyFilters({ division_id: '1 OR 1=1' })).toThrow(BadRequestException);
    expect(() => parseSurveyFilters({ to: '03/11/2026' })).toThrow(BadRequestException);
  });
});

describe('DashboardService.surveys', () => {
  const setup = () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ total: 1 }])
      .mockResolvedValueOnce([{ id: 'r1' }]);
    return { query, service: new DashboardService({ query } as any) };
  };

  it('scopes supervisors to their districts and numbers filter parameters after the scope', async () => {
    const { query, service } = setup();
    const result = await service.surveys(
      { user_id: 'sup-1', role_code: 'SUPERVISOR' },
      parseSurveyFilters({ status: 'PENDING_CONFIRMATION', search: '50%_off' }),
      '2',
      '10',
    );

    const [countSql, countParams] = query.mock.calls[0];
    expect(countSql).toContain('scoped_assignment.user_id = $1');
    expect(countSql).toContain('= $3');
    expect(countParams).toEqual(['sup-1', 'SUPERVISOR', 'PENDING_CONFIRMATION', '%50\\%\\_off%']);

    const [rowsSql, rowsParams] = query.mock.calls[1];
    expect(rowsSql).toContain('LIMIT $5 OFFSET $6');
    expect(rowsParams.slice(-2)).toEqual([10, 10]);
    expect(result).toEqual({ items: [{ id: 'r1' }], total: 1, page: 2, limit: 10 });
  });

  it('returns nothing for users without a district role', async () => {
    const { query, service } = setup();
    await service.surveys({ user_id: 'x' }, parseSurveyFilters({}));
    expect(query.mock.calls[0][0]).toContain('WHERE FALSE');
  });
});
