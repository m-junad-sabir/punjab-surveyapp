import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AssignmentActor,
  DistrictAssignmentService,
} from './district-assignment.service';

describe('DistrictAssignmentService', () => {
  const supervisor: AssignmentActor = {
    user_id: 'supervisor-1',
    role_code: 'SUPERVISOR',
    permissions: ['assignments.view', 'assignments.create', 'assignments.update', 'assignments.delete'],
  };

  function setup(districtIsAccessible = true) {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM districts district')) {
        return districtIsAccessible ? [{ id: 8 }] : [];
      }
      if (sql.includes('FROM users user_account')) {
        return [{ role_code: 'SURVEYOR', is_active: true }];
      }
      if (sql.includes('INSERT INTO user_district_assignments')) {
        return [{
          id: '12',
          user_id: 'surveyor-1',
          district_id: 8,
          assignment_role: 'SURVEYOR',
          supervisor_id: null,
        }];
      }
      return [];
    });
    const manager = { query };
    const dataSource = {
      query,
      transaction: jest.fn((operation: (value: typeof manager) => Promise<unknown>) =>
        operation(manager),
      ),
    };
    return {
      service: new DistrictAssignmentService(dataSource as unknown as DataSource),
      query,
      dataSource,
    };
  }

  it("lets a supervisor assign a surveyor only in the supervisor's districts", async () => {
    const { service, query } = setup();

    await expect(service.createAssignment(supervisor, {
      user_id: 'surveyor-1',
      district_id: 8,
      assignment_role: 'SURVEYOR',
    })).resolves.toMatchObject({ user_id: 'surveyor-1', district_id: 8 });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('scoped_assignment.assignment_role = $3'),
      [8, 'supervisor-1', 'SUPERVISOR'],
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_district_assignments'),
      ['surveyor-1', 8, 'SURVEYOR', null, 'supervisor-1'],
    );
  });

  it("rejects assignments outside the supervisor's districts before inserting", async () => {
    const { service, query } = setup(false);

    await expect(service.createAssignment(supervisor, {
      user_id: 'surveyor-1',
      district_id: 9,
      assignment_role: 'SURVEYOR',
    })).rejects.toThrow(NotFoundException);
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_district_assignments'),
      expect.anything(),
    );
  });

  it('does not let a supervisor create another supervisor assignment', async () => {
    const { service } = setup();

    await expect(service.createAssignment(supervisor, {
      user_id: 'supervisor-2',
      district_id: 8,
      assignment_role: 'SUPERVISOR',
    })).rejects.toThrow(ForbiddenException);
  });
});
