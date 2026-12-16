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
    expect(sql).toContain('sr.response_code');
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

describe('SurveyResponseService.listReturnedForSurveyor', () => {
  it('returns only the caller’s rejected responses with reviewer and section details', async () => {
    const query = jest.fn().mockResolvedValue([{ response_id: 'r1', rejection_reason: 'Complete section D.' }]);
    const service = new SurveyResponseService({ query } as unknown as DataSource);

    const result = await service.listReturnedForSurveyor('surveyor-1');

    expect(result).toEqual([{ response_id: 'r1', rejection_reason: 'Complete section D.' }]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("sr.status = 'REJECTED'"),
      ['surveyor-1'],
    );
    expect(query.mock.calls[0][0]).toContain('u.full_name AS rejected_by_name');
    expect(query.mock.calls[0][0]).toContain('sr.rejection_section_code');
    expect(query.mock.calls[0][0]).toContain('sr.response_code, iu.unit_code');
  });
});

describe('IndustrialUnitService decisions', () => {
  it('approves pending responses and records their revision in the review log', async () => {
    const manager = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM industrial_units unit')) {
          return [{ id: 'u1', name: 'Unit', approval_status: 'PENDING' }];
        }
        if (sql.includes('FROM survey_responses response')) {
          return [{ id: 'r1', revision: 1 }];
        }
        return [];
      }),
    };
    const dataSource = {
      transaction: jest.fn((operation: (transactionManager: typeof manager) => Promise<unknown>) =>
        operation(manager),
      ),
    };
    const service = new IndustrialUnitService({} as any, dataSource as unknown as DataSource);

    await service.approveUnit('u1', {
      user_id: 'sup-1',
      role_code: 'SUPERVISOR',
      permissions: ['SURVEY_CONFIRM'],
    });

    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'CONFIRMED'"),
      ['sup-1', 'r1'],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining("'CONFIRMED', $2, $3, $4, $5"),
      ['u1', 'sup-1', 'r1', null, 1],
    );
  });
});

describe('IndustrialUnitService.findAll', () => {
  it('paginates owner-scoped units and returns a total pending count', async () => {
    const items = [{ id: 'u1' }];
    const unitRepo = {
      findAndCount: jest.fn().mockResolvedValue([items, 123]),
      count: jest.fn().mockResolvedValue(7),
    };
    const dataSource = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 7 }])
        .mockResolvedValueOnce([]),
    };
    const service = new IndustrialUnitService(unitRepo as any, dataSource as unknown as DataSource);

    const result = await service.findAll(
      { user_id: 'surveyor-1', role_code: 'SURVEYOR' },
      '2',
      '25',
      'PENDING',
    );

    expect(result).toEqual({
      items: [{ ...items[0], response_code: null }],
      page: 2,
      limit: 25,
      total: 123,
      total_pages: 5,
      pending_count: 7,
    });
    expect(unitRepo.findAndCount).toHaveBeenCalledWith({
      where: {
        created_by: 'surveyor-1',
        district_id: expect.anything(),
        approval_status: 'PENDING',
      },
      order: { created_at: 'DESC', id: 'DESC' },
      skip: 25,
      take: 25,
    });
    expect(unitRepo.count).toHaveBeenCalledWith({
      where: {
        created_by: 'surveyor-1',
        district_id: expect.anything(),
        approval_status: 'PENDING',
      },
    });
  });

  it('uses the default page size and permits supervisors to list all units', async () => {
    const unitRepo = {
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      count: jest.fn().mockResolvedValue(0),
    };
    const dataSource = { query: jest.fn().mockResolvedValue([{ id: 7 }]) };
    const service = new IndustrialUnitService(unitRepo as any, dataSource as unknown as DataSource);

    const result = await service.findAll({
      user_id: 'supervisor-1',
      role_code: 'SUPERVISOR',
      permissions: ['SURVEY_CONFIRM'],
    });

    expect(result).toMatchObject({ page: 1, limit: 50, total_pages: 0 });
    expect(unitRepo.findAndCount).toHaveBeenCalledWith({
      where: { district_id: expect.anything() },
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
    const dataSource = { query: jest.fn().mockResolvedValue([{ id: 3 }]) };
    const service = new IndustrialUnitService(unitRepo as any, dataSource as unknown as DataSource);

    await expect(service.findOne('unit-2', {
      user_id: 'surveyor-1',
      role_code: 'SURVEYOR',
    })).rejects.toThrow('not found');
    expect(unitRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'unit-2', created_by: 'surveyor-1', district_id: expect.anything() },
    });
  });

  it('returns the latest response code from the unit detail lookup', async () => {
    const unit = { id: 'unit-1', unit_code: 'PIU_1311_LHE_00042' };
    const unitRepo = { findOne: jest.fn().mockResolvedValue(unit) };
    const dataSource = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 3 }])
        .mockResolvedValueOnce([{ response_code: 'PIS_00042' }]),
    };
    const service = new IndustrialUnitService(unitRepo as any, dataSource as unknown as DataSource);

    await expect(service.findOne('unit-1', { user_id: 'surveyor-1', role_code: 'SURVEYOR' }))
      .resolves.toMatchObject({ ...unit, response_code: 'PIS_00042' });
  });

  it('searches by either formal code and adds the latest response code to unit cards', async () => {
    const units = [{ id: 'unit-1', unit_code: 'PIU_1311_LHE_00042' }];
    const unitRepo = {
      findAndCount: jest.fn().mockResolvedValue([units, 1]),
      count: jest.fn().mockResolvedValue(0),
    };
    const dataSource = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 3 }])
        .mockResolvedValueOnce([{ id: 'unit-1' }])
        .mockResolvedValueOnce([{ unit_id: 'unit-1', response_code: 'PIS_00042' }]),
    };
    const service = new IndustrialUnitService(unitRepo as any, dataSource as unknown as DataSource);

    await expect(service.findAll(
      { user_id: 'surveyor-1', role_code: 'SURVEYOR' },
      undefined,
      undefined,
      undefined,
      'PIS_00042',
    ))
      .resolves.toMatchObject({
        items: [{ unit_code: 'PIU_1311_LHE_00042', response_code: 'PIS_00042' }],
        total: 1,
      });
    expect(dataSource.query.mock.calls[1][0]).toContain('response.response_code ILIKE $1');
    expect(dataSource.query.mock.calls[1][1]).toEqual(['%PIS_00042%']);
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
