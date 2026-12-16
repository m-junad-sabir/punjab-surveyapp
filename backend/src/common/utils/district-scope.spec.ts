import { scopeByDistricts } from './district-scope';

describe('scopeByDistricts', () => {
  it('leaves admins unrestricted', () => {
    expect(scopeByDistricts({ user_id: 'admin-1', role_code: 'ADMIN' }, 'unit.district_id'))
      .toEqual({ where: 'TRUE', parameters: [] });
  });

  it('scopes supervisors and surveyors to active assignments of their own role', () => {
    expect(scopeByDistricts(
      { user_id: 'supervisor-1', role_code: 'SUPERVISOR' },
      'unit.district_id',
      2,
    )).toMatchObject({
      where: expect.stringContaining('scoped_assignment.assignment_role = $3'),
      parameters: ['supervisor-1', 'SUPERVISOR'],
    });
    expect(scopeByDistricts(
      { user_id: 'surveyor-1', role_code: 'SURVEYOR' },
      'response.district_id',
    )).toMatchObject({
      where: expect.stringContaining('scoped_assignment.assignment_role = $2'),
      parameters: ['surveyor-1', 'SURVEYOR'],
    });
  });

  it('denies users without a district role rather than broadening their scope', () => {
    expect(scopeByDistricts({ user_id: 'unknown-1' }, 'unit.district_id'))
      .toEqual({ where: 'FALSE', parameters: [] });
  });
});
