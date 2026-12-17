import { normalizeEffectivePermissions, persistedPermissionCodes } from './permissions';

describe('effective permissions', () => {
  it('lets DENY override role grants without preserving a legacy alias for partial access', () => {
    expect(normalizeEffectivePermissions([
      { code: 'USER_CREATE', effect: 'ALLOW' },
      { code: 'users.create', effect: 'DENY' },
      { code: 'SURVEY_CONFIRM', effect: 'ALLOW' },
      { code: 'surveys.reject', effect: 'DENY' },
    ])).toEqual(['surveys.approve']);
  });

  it('expands canonical grants to legacy codes for existing clients', () => {
    expect(persistedPermissionCodes(['users.create', 'surveys.approve']))
      .toEqual(expect.arrayContaining(['users.create', 'USER_CREATE']));
    expect(persistedPermissionCodes(['surveys.approve', 'surveys.reject']))
      .toContain('SURVEY_CONFIRM');
  });
});
