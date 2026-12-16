import { DataSource, Repository } from 'typeorm';
import { SurveyResponse } from '../../dal/entities/survey-response.entity';
import { PhotoService } from './photo.service';
import { SyncPayload, SyncService } from './sync.service';

describe('Section B sync', () => {
  const questions = [
    { id: 1, question_code: 'B_OPERATION_STATUS', answer_type: 'SINGLE_CHOICE', lookup_type_id: 20 },
    { id: 2, question_code: 'B_OPERATION_MONTHS', answer_type: 'MULTI_CHOICE', lookup_type_id: null },
    { id: 3, question_code: 'B_CLOSURE_REASON', answer_type: 'TEXT', lookup_type_id: null },
    { id: 4, question_code: 'B_OPERATIONAL_HOURS', answer_type: 'REPEATING_GROUP', lookup_type_id: null },
  ];

  function setup(
    status: 'RUNNING' | 'PERM_CLOSED',
    existing: Partial<SurveyResponse> | null = null,
    isAssigned = true,
  ) {
    const query = jest.fn(async (sql: string, parameters?: unknown[]) => {
      if (sql.includes('SELECT q.id, q.question_code')) {
        const ids = parameters?.[0] as number[];
        return questions.filter((question) => ids.includes(question.id));
      }
      if (sql.includes("lt.code = 'OPERATION_STATUS'")) return [{ code: status }];
      if (sql.includes("lt.code = 'DAILY_HOURS'")) return [{ id: 21 }];
      if (sql.includes('unit.district_id IS NOT NULL')) {
        return isAssigned ? [{ district_id: 1, assigned_supervisor_id: 'supervisor-id' }] : [];
      }
      if (sql.includes('SELECT unit.unit_code')) return [{
        unit_code: null,
        mapped_district_id: 1,
        short_code: 'LHE',
        district_name: 'Lahore',
        psic_code: '1311',
        psic_class_text: null,
      }];
      if (sql.includes("nextval('industrial_unit_code_seq')")) return [{ sequence_no: '1' }];
      if (sql.includes('UPDATE industrial_units SET unit_code')) return [{ unit_code: 'PIU_1311_LHE_00001' }];
      if (sql.includes("nextval('survey_response_code_seq')")) return [{ sequence_no: 1 }];
      return [];
    });
    const trx = {
      findOne: jest.fn().mockResolvedValue(existing),
      query,
      create: jest.fn((_entity, values) => values),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const dataSource = {
      query: jest.fn(async (sql: string) => sql.includes('INSERT INTO sync_log') ? [{ id: 1 }] : []),
      transaction: jest.fn(async (operation: (manager: typeof trx) => Promise<unknown>) => operation(trx)),
    };
    const photoService = { attachRequiredPhotos: jest.fn().mockResolvedValue(undefined) };
    const service = new SyncService(
      {} as Repository<SurveyResponse>,
      dataSource as unknown as DataSource,
      photoService as unknown as PhotoService,
    );
    const payload = (answers: SyncPayload['responses'][number]['answers']): SyncPayload => ({
      device_id: 'device-id',
      user_id: 'surveyor-id',
      responses: [{
        response_id: 'response-id',
        form_id: 1,
        unit_id: 'unit-id',
        started_at: '2026-01-01T00:00:00.000Z',
        submitted_at: '2026-01-02T00:00:00.000Z',
        answers,
      }],
    });
    return { service, trx, query, payload };
  }

  it('rejects invalid working months before writing the response', async () => {
    const { service, trx, payload } = setup('RUNNING');
    const result = await service.syncBatch(payload([
      { question_id: 1, answer_value: 10 },
      { question_id: 4, answer_value: { working_months_per_year: 13 } },
    ]));

    expect(result.results[0]).toMatchObject({
      status: 'failed',
      message: 'Total working months per year must be a whole number between 1 and 12.',
    });
    expect(trx.save).not.toHaveBeenCalled();
  });

  it('rejects a malformed working schedule before writing the response', async () => {
    const { service, trx, payload } = setup('RUNNING');
    const result = await service.syncBatch(payload([
      { question_id: 1, answer_value: 10 },
      { question_id: 4, answer_value: [{ working_months_per_year: 13 }] },
    ]));

    expect(result.results[0]).toMatchObject({
      status: 'failed',
      message: 'Provide a valid working schedule.',
    });
    expect(trx.save).not.toHaveBeenCalled();
  });

  it('saves the operating branch with selected months and working schedule', async () => {
    const { service, query, payload, trx } = setup('RUNNING');
    const result = await service.syncBatch(payload([
      { question_id: 1, answer_value: 10 },
      { question_id: 2, answer_value: { operating_months: [1, 2, 12] } },
      { question_id: 4, answer_value: {
        daily_shift_id: 21,
        working_days_per_week: 7,
        working_months_per_year: 12,
        daily_hours: 7,
      } },
    ]));

    expect(result.results[0].status).toBe('synced');
    const operationInsert = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO sec_b_operations'));
    expect(operationInsert?.[1]).toEqual(['response-id', [1, 2, 12], 10, null, 21, 7, 7, 12]);
    const savedResponse = trx.save.mock.calls.find(([entity]) => entity === SurveyResponse)?.[1];
    expect(savedResponse).toMatchObject({
      district_id: 1,
      assigned_supervisor_id: 'supervisor-id',
    });
  });

  it('refuses to sync a survey outside the surveyor’s active district assignments', async () => {
    const { service, trx, payload } = setup('RUNNING', null, false);

    const result = await service.syncBatch(payload([
      { question_id: 1, answer_value: 10 },
    ]));

    expect(result.results[0]).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('not assigned to your account'),
    });
    expect(trx.save).not.toHaveBeenCalled();
  });

  it('stores the existing six-day default for a blank operating schedule', async () => {
    const { service, query, payload } = setup('RUNNING');
    const result = await service.syncBatch(payload([
      { question_id: 1, answer_value: 10 },
    ]));

    expect(result.results[0].status).toBe('synced');
    const operationInsert = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO sec_b_operations'));
    expect(operationInsert?.[1]).toEqual(['response-id', null, 10, null, null, null, 6, null]);
  });

  it('discards stale hours and months for a permanently closed response', async () => {
    const { service, query, payload } = setup('PERM_CLOSED');
    const result = await service.syncBatch(payload([
      { question_id: 1, answer_value: 10 },
      { question_id: 2, answer_value: { operating_months: [1, 2] } },
      { question_id: 3, answer_value: { closure_reason: 'Closed' } },
      { question_id: 4, answer_value: { daily_hours: 8, working_days_per_week: 9, working_months_per_year: 13 } },
    ]));

    expect(result.results[0].status).toBe('synced');
    const operationInsert = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO sec_b_operations'));
    expect(operationInsert?.[1]).toEqual(['response-id', null, 10, 'Closed', null, null, null, null]);
  });

  it('resubmits a returned response as the next revision and clears the active rejection', async () => {
    const { service, trx, query, payload } = setup('RUNNING', {
      id: 'response-id',
      status: 'REJECTED',
      surveyor_id: 'surveyor-id',
      unit_id: 'unit-id',
      revision: 3,
      rejection_reason: 'Complete the missing section.',
    } as SurveyResponse);
    const result = await service.syncBatch(payload([
      { question_id: 1, answer_value: 10 },
    ]));

    expect(result.results[0]).toMatchObject({
      status: 'synced',
      revision: 4,
      response_code: 'PIS_00001',
      unit_code: 'PIU_1311_LHE_00001',
      message: 'Returned survey resubmitted as revision 4.',
    });
    const saved = trx.save.mock.calls.find(([entity]) => entity === SurveyResponse)?.[1];
    expect(saved).toMatchObject({
      status: 'SUBMITTED',
      response_code: 'PIS_00001',
      revision: 4,
      rejection_reason: null,
      rejected_by: null,
      rejection_section_code: null,
      answers_snapshot: [{ question_id: 1, answer_value: 10 }],
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("SET approval_status = 'PENDING'"),
      ['unit-id'],
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("'SUBMITTED', $2, $3, $4"),
      ['unit-id', 'surveyor-id', 'response-id', 4],
    );
  });
});

describe('sync preflight option validation', () => {
  function service(optionTypes: Record<number, number>) {
    const dataSource = {
      query: jest.fn(async (sql: string, parameters?: unknown[]) => {
        if (sql.includes('FROM survey_questions')) {
          return [
            { id: 1, question_code: 'A_UNIT_TYPE', answer_type: 'SINGLE_CHOICE', lookup_type_id: 5 },
            { id: 2, question_code: 'D_HIRING_CHANNEL', answer_type: 'MULTI_CHOICE', lookup_type_id: 7 },
          ];
        }
        const ids = parameters?.[0] as number[];
        return ids.filter((id) => optionTypes[id]).map((id) => ({ id, type_id: optionTypes[id] }));
      }),
    };
    return new SyncService({} as Repository<SurveyResponse>, dataSource as unknown as DataSource, {} as PhotoService);
  }
  const response = (answers: SyncPayload['responses'][number]['answers']) => [{
    response_id: 'r', form_id: 1, started_at: '', submitted_at: '', answers,
  }];

  it('accepts options from the question lookup list and rejects foreign or unknown ones', async () => {
    const svc = service({ 50: 5, 70: 7, 71: 7, 99: 9 });
    await expect(svc.validateInputValues(response([
      { question_id: 1, answer_value: { option_id: 50, other_text: '' } },
      { question_id: 2, answer_value: [70, 71] },
    ]))).resolves.toBeUndefined();
    await expect(svc.validateInputValues(response([{ question_id: 1, answer_value: 99 }])))
      .rejects.toThrow('A_UNIT_TYPE: Select a valid available option.');
    await expect(svc.validateInputValues(response([{ question_id: 2, answer_value: { option_ids: [70, 12345] } }])))
      .rejects.toThrow('D_HIRING_CHANNEL: Select a valid available option.');
  });
});

describe('SyncService.getReturnedResponse', () => {
  it('returns the saved answer payload only for its owning surveyor', async () => {
    const answers = [{ question_id: 1, answer_value: 'Updated name' }];
    const query = jest.fn().mockResolvedValue([{
      response_id: 'response-1',
      unit_id: 'unit-1',
      unit_name: 'Test unit',
      form_id: 1,
      device_id: 'device-1',
      gps_lat: 31.5,
      gps_lng: 74.3,
      gps_accuracy_m: 10,
      started_at: '2026-01-01T00:00:00.000Z',
      submitted_at: '2026-01-02T00:00:00.000Z',
      revision: 2,
      rejection_reason: 'Complete section A.',
      rejected_by_name: 'Reviewer',
      rejected_at: '2026-01-03T00:00:00.000Z',
      rejection_section_code: 'A',
      answers_snapshot: answers,
    }]);
    const service = new SyncService(
      {} as Repository<SurveyResponse>,
      { query } as unknown as DataSource,
      {} as PhotoService,
    );

    await expect(service.getReturnedResponse('response-1', 'owner-1')).resolves.toMatchObject({
      response_id: 'response-1',
      unit_id: 'unit-1',
      answers,
      revision: 2,
    });
    expect(query.mock.calls[0][1]).toEqual(['response-1', 'owner-1']);
    expect(query.mock.calls[0][0]).toContain("sr.status = 'REJECTED'");
  });

  it('does not disclose returned responses to another surveyor', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new SyncService(
      {} as Repository<SurveyResponse>,
      { query } as unknown as DataSource,
      {} as PhotoService,
    );

    await expect(service.getReturnedResponse('response-1', 'other-user'))
      .rejects.toThrow('Returned survey not found.');
  });
});
