import { DataSource } from 'typeorm';
import { PermissionAdminService } from './permission-admin.service';

type MockManager = {
  query: jest.Mock<Promise<unknown>, [sql: string, parameters?: unknown[]]>;
};

describe('PermissionAdminService', () => {
  const actor = { user_id: 'admin-user', role_code: 'ADMIN' };

  it('updates role grants, retains compatibility aliases, and audits the change', async () => {
    const role = { id: 1, code: 'ADMIN', name: 'Admin' };
    const manager: MockManager = {
      query: jest.fn(async (sql: string, _parameters?: unknown[]) => {
        if (sql.includes('FROM roles WHERE id = $1 FOR UPDATE')) return [role];
        if (sql.includes('FROM role_permissions')) return [{ code: 'permissions.manage' }];
        return [];
      }),
    };
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: MockManager) => Promise<unknown>) =>
        callback(manager)),
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM roles WHERE id = $1')) return [role];
        if (sql.includes('FROM role_permissions')) {
          return [{ code: 'permissions.manage' }, { code: 'users.create' }];
        }
        return [];
      }),
    } as unknown as DataSource;
    const service = new PermissionAdminService(dataSource);

    const result = await service.updateRolePermissions(
      actor,
      role.id,
      ['permissions.manage', 'users.create'],
    );

    expect(result.permissions.find(({ code }) => code === 'users.create')?.granted).toBe(true);
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO role_permissions'),
      [role.id, expect.arrayContaining(['users.create', 'USER_CREATE', 'permissions.manage'])],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE users SET token_version = token_version + 1'),
      [role.id],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_admin_audit'),
      expect.arrayContaining([actor.user_id, 'ROLE_PERMISSIONS_UPDATED']),
    );
  });

  it('stores DENY exceptions, scopes replacement to managed permissions, and audits the change', async () => {
    const userId = 'surveyor-user';
    const manager: MockManager = {
      query: jest.fn(async (sql: string, _parameters?: unknown[]) => {
        if (sql.includes('FROM users account')) return [{ id: userId, role_code: 'SURVEYOR' }];
        if (sql.includes('SELECT id FROM permissions')) return [{ id: 12 }];
        return [];
      }),
    };
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: MockManager) => Promise<unknown>) =>
        callback(manager)),
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT account.id')) {
          return [{ id: userId, username: 'surveyor', full_name: 'Surveyor', role_code: 'SURVEYOR' }];
        }
        if (sql.includes("SELECT permission.code, 'ALLOW'")) {
          return [
            { code: 'surveys.approve', effect: 'ALLOW' },
            { code: 'surveys.reject', effect: 'DENY' },
          ];
        }
        if (sql.includes('SELECT permission.code, user_permission.effect')) {
          return [{ code: 'surveys.reject', effect: 'DENY' }];
        }
        return [];
      }),
    } as unknown as DataSource;
    const service = new PermissionAdminService(dataSource);

    const result = await service.updateUserOverrides(actor, userId, [
      { code: 'surveys.reject', effect: 'DENY' },
    ]);

    expect(result.overrides).toEqual([{ code: 'surveys.reject', effect: 'DENY' }]);
    expect(result.effective_permission_codes).toEqual(['surveys.approve']);
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('permission.code = ANY($2::text[])'),
      [userId, expect.arrayContaining(['surveys.reject', 'SURVEY_CONFIRM'])],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE users SET token_version = token_version + 1'),
      [userId],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_admin_audit'),
      expect.arrayContaining([actor.user_id, userId, 'USER_PERMISSIONS_UPDATED']),
    );
  });
});
