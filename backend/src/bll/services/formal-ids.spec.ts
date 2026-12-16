import { EntityManager } from 'typeorm';
import { assignResponseCode, assignUnitCode } from './formal-ids';

describe('formal ID assignment', () => {
  it('uses the same Punjab-wide sequence for units in different districts', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{
        unit_code: null,
        mapped_district_id: 8,
        short_code: 'LHE',
        district_name: 'Lahore',
        psic_code: '1311',
        psic_class_text: null,
      }])
      .mockResolvedValueOnce([{ sequence_no: '42' }])
      .mockImplementationOnce(async (_sql, [, code]) => [{ unit_code: code }])
      .mockResolvedValueOnce([{
        unit_code: null,
        mapped_district_id: 22,
        short_code: 'MUX',
        district_name: 'Multan',
        psic_code: '4520',
        psic_class_text: null,
      }])
      .mockResolvedValueOnce([{ sequence_no: '43' }])
      .mockImplementationOnce(async (_sql, [, code]) => [{ unit_code: code }]);
    const manager = { query } as unknown as EntityManager;

    await expect(assignUnitCode(manager, 'unit-1'))
      .resolves.toEqual({
        unit_code: 'PIU_1311_LHE_00042',
        unit_code_pending_reason: null,
      });
    await expect(assignUnitCode(manager, 'unit-2'))
      .resolves.toEqual({
        unit_code: 'PIU_4520_MUX_00043',
        unit_code_pending_reason: null,
      });
    expect(query.mock.calls[1]).toEqual([expect.stringContaining("nextval('industrial_unit_code_seq')")]);
    expect(query.mock.calls[4]).toEqual(query.mock.calls[1]);
  });

  it('uses the manually entered PSIC digits and leaves unmapped districts uncoded', async () => {
    const mappedQuery = jest.fn()
      .mockResolvedValueOnce([{
        unit_code: null,
        mapped_district_id: 8,
        short_code: 'LHE',
        district_name: 'Lahore',
        psic_code: null,
        psic_class_text: 'PSIC 4520',
      }])
      .mockResolvedValueOnce([{ sequence_no: '1' }])
      .mockResolvedValueOnce([{ unit_code: 'PIU_4520_LHE_00001' }]);
    await expect(assignUnitCode({ query: mappedQuery } as unknown as EntityManager, 'unit-1'))
      .resolves.toMatchObject({ unit_code: 'PIU_4520_LHE_00001' });

    const unmappedQuery = jest.fn().mockResolvedValue([{
      unit_code: null,
      mapped_district_id: 99,
      short_code: null,
      district_name: 'Unmapped District',
      psic_code: null,
      psic_class_text: null,
    }]);
    await expect(assignUnitCode({ query: unmappedQuery } as unknown as EntityManager, 'unit-2'))
      .resolves.toEqual({
        unit_code: null,
        unit_code_pending_reason: 'No district short code is configured for Unmapped District.',
      });
    expect(unmappedQuery).toHaveBeenCalledTimes(1);
  });

  it('uses 0000 when no PSIC is available and preserves an already-issued unit code', async () => {
    const newUnitQuery = jest.fn()
      .mockResolvedValueOnce([{
        unit_code: null,
        mapped_district_id: 8,
        short_code: 'LHE',
        district_name: 'Lahore',
        psic_code: null,
        psic_class_text: null,
      }])
      .mockResolvedValueOnce([{ sequence_no: '1' }])
      .mockResolvedValueOnce([{ unit_code: 'PIU_0000_LHE_00001' }]);
    await expect(assignUnitCode({ query: newUnitQuery } as unknown as EntityManager, 'unit-1'))
      .resolves.toMatchObject({ unit_code: 'PIU_0000_LHE_00001' });

    const existingUnitQuery = jest.fn().mockResolvedValue([{
      unit_code: 'PIU_1311_LHE_00042',
      mapped_district_id: 8,
      short_code: 'LHE',
      district_name: 'Lahore',
      psic_code: '4520',
      psic_class_text: null,
    }]);
    await expect(assignUnitCode({ query: existingUnitQuery } as unknown as EntityManager, 'unit-1'))
      .resolves.toEqual({
        unit_code: 'PIU_1311_LHE_00042',
        unit_code_pending_reason: null,
      });
    expect(existingUnitQuery).toHaveBeenCalledTimes(1);
  });

  it('allocates global response codes without truncating sequence values', async () => {
    const query = jest.fn().mockResolvedValue([{ sequence_no: '100000' }]);
    await expect(assignResponseCode({ query } as unknown as EntityManager))
      .resolves.toBe('PIS_100000');
    await expect(assignResponseCode({ query } as unknown as EntityManager, 'PIS_00042'))
      .resolves.toBe('PIS_00042');
    expect(query).toHaveBeenCalledTimes(1);
  });
});
