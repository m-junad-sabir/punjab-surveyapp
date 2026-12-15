import { DataSource } from 'typeorm';
import { SurveyResponseService } from './survey-response.service';
import { IndustrialUnitService } from './industrial-unit.service';

describe('SurveyResponseService.listApprovedForSurveyor', () => {
  let query: jest.Mock;
  let service: SurveyResponseService;

  beforeEach(() => {
    query = jest.fn()
      .mockResolvedValueOnce([{ approved: 21, awaiting_review: 4, returned: 2 }])
      .mockResolvedValueOnce([{ id: 'r1', status: 'CONFIRMED' }]);
    service = new SurveyResponseService({ query } as unknown as DataSource);
  });

  it('returns 10 per page, scoped to the user, newest approval first', async () => {
    const result = await service.listApprovedForSurveyor('user-1', '3');

    expect(result).toEqual({
      items: [{ id: 'r1', status: 'CONFIRMED' }],
      page: 3,
      pageSize: 10,
      total: 21,
      totalPages: 3,
      counts: { approved: 21, awaiting_review: 4, returned: 2 },
    });
    const [sql, params] = query.mock.calls[1];
    expect(params).toEqual(['user-1', 10, 20]);
    expect(sql).toContain('sr.surveyor_id = $1');
    expect(sql).toMatch(/ORDER BY sr\.confirmed_at DESC NULLS LAST, sr\.id DESC/);
    expect(sql).toContain('NULL::varchar AS response_code');
    expect(sql).toContain('log.remarks AS last_remarks');
    expect(query.mock.calls[0][1]).toEqual(['user-1']);
    expect(query.mock.calls[0][0]).toContain("sr.status IN ('RETURNED', 'REJECTED')");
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

describe('IndustrialUnitService.findAll', () => {
  it('paginates owner-scoped units and returns a total pending count', async () => {
    const items = [{ id: 'u1' }];
    const unitRepo = {
      findAndCount: jest.fn().mockResolvedValue([items, 123]),
      count: jest.fn().mockResolvedValue(7),
    };
    const service = new IndustrialUnitService(unitRepo as any, {} as DataSource);

    const result = await service.findAll({ user_id: 'surveyor-1' }, '2', '25', 'PENDING');

    expect(result).toEqual({
      items,
      page: 2,
      limit: 25,
      total: 123,
      total_pages: 5,
      pending_count: 7,
    });
    expect(unitRepo.findAndCount).toHaveBeenCalledWith({
      where: { created_by: 'surveyor-1', approval_status: 'PENDING' },
      order: { created_at: 'DESC', id: 'DESC' },
      skip: 25,
      take: 25,
    });
    expect(unitRepo.count).toHaveBeenCalledWith({
      where: { created_by: 'surveyor-1', approval_status: 'PENDING' },
    });
  });

  it('uses the default page size and permits supervisors to list all units', async () => {
    const unitRepo = {
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      count: jest.fn().mockResolvedValue(0),
    };
    const service = new IndustrialUnitService(unitRepo as any, {} as DataSource);

    const result = await service.findAll({ user_id: 'supervisor-1', permissions: ['SURVEY_CONFIRM'] });

    expect(result).toMatchObject({ page: 1, limit: 50, total_pages: 0 });
    expect(unitRepo.findAndCount).toHaveBeenCalledWith({
      where: {},
      order: { created_at: 'DESC', id: 'DESC' },
      skip: 0,
      take: 50,
    });
  });

  it('applies the same owner scope to single-unit lookups', async () => {
    const unitRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      findAndCount: jest.fn(),
      count: jest.fn(),
    };
    const service = new IndustrialUnitService(unitRepo as any, {} as DataSource);

    await expect(service.findOne('unit-2', { user_id: 'surveyor-1' })).rejects.toThrow('not found');
    expect(unitRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'unit-2', created_by: 'surveyor-1' },
    });
  });

  it.each([
    ['0', undefined, undefined],
    [undefined, '101', undefined],
    [undefined, undefined, 'INVALID'],
  ])('rejects invalid pagination or status parameters (%p, %p, %p)', async (page, limit, status) => {
    const unitRepo = { findAndCount: jest.fn(), count: jest.fn() };
    const service = new IndustrialUnitService(unitRepo as any, {} as DataSource);

    await expect(service.findAll({ user_id: 'surveyor-1' }, page, limit, status)).rejects.toThrow();
    expect(unitRepo.findAndCount).not.toHaveBeenCalled();
  });
});
