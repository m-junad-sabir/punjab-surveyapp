import { BadRequestException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { IndustrialUnit } from '../../dal/entities/industrial-unit.entity';
import { IndustrialUnitService } from './industrial-unit.service';

describe('IndustrialUnitService review decisions', () => {
  function setup() {
    const manager = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT unit.id, unit.name, unit.approval_status')) {
          return [{ id: 'unit-1', name: 'Test Unit', approval_status: 'PENDING' }];
        }
        if (sql.includes('SELECT response.id, response.revision')) {
          return [{ id: 'response-1', revision: 2 }];
        }
        return [];
      }),
    };
    const dataSource = {
      transaction: jest.fn((operation: (transactionManager: typeof manager) => Promise<unknown>) =>
        operation(manager),
      ),
    };
    const service = new IndustrialUnitService(
      {} as Repository<IndustrialUnit>,
      dataSource as unknown as DataSource,
    );
    return { service, manager, dataSource };
  }

  it('requires a rejection reason with at least 10 non-whitespace characters', async () => {
    const { service, dataSource } = setup();

    await expect(service.rejectUnit('unit-1', {
      user_id: 'reviewer-1',
      role_code: 'ADMIN',
    }, { remarks: '  too short  ' }))
      .rejects.toThrow(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('returns the unit and records the reason and revision in one transaction', async () => {
    const { service, manager, dataSource } = setup();

    await service.rejectUnit('unit-1', {
      user_id: 'reviewer-1',
      role_code: 'ADMIN',
    }, {
      remarks: '  Please complete the employment section.  ',
      section_code: 'D',
    });

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining("SET approval_status = 'RETURNED'"),
      ['unit-1'],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'REJECTED', rejection_reason = $1"),
      ['Please complete the employment section.', 'reviewer-1', 'D', 'response-1'],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining("'REJECTED', $2, $3, $4, $5, $6"),
      ['unit-1', 'reviewer-1', 'response-1', 'Please complete the employment section.', 2, 'D'],
    );
  });

  it('scopes supervisor approval transactions to their active districts', async () => {
    const { service, manager } = setup();

    await service.approveUnit('unit-1', {
      user_id: 'supervisor-1',
      role_code: 'SUPERVISOR',
      permissions: ['SURVEY_CONFIRM'],
    });

    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('scoped_assignment.assignment_role = $3'),
      ['unit-1', 'supervisor-1', 'SUPERVISOR'],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('scoped_assignment.assignment_role = $4'),
      ['unit-1', null, 'supervisor-1', 'SUPERVISOR'],
    );
  });
});
