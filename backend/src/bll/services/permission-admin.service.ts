import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import {
  isManagedPermission,
  LEGACY_PERMISSION_ALIASES,
  loadEffectivePermissions,
  MANAGED_PERMISSION_CODES,
  persistedPermissionCodes,
  PERMISSION_DEFINITIONS,
} from '../../common/utils/permissions';
import { writeUserAdminAudit } from '../../common/utils/user-admin-audit';

const MANAGED_AND_LEGACY_PERMISSION_CODES = persistedPermissionCodes(MANAGED_PERMISSION_CODES);

export interface PermissionAdminActor {
  user_id: string;
  role_code?: string;
}

interface RolePermissionUpdate {
  role_id: number;
  permission_codes: string[];
}

export interface UserPermissionOverride {
  code: string;
  effect: 'ALLOW' | 'DENY';
}

interface QueryExecutor {
  query<T = unknown>(query: string, parameters?: unknown[]): Promise<T>;
}

@Injectable()
export class PermissionAdminService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getRoleMatrix(actor: PermissionAdminActor) {
    this.assertAdmin(actor);
    const [roles, links] = await Promise.all([
      this.dataSource.query<Array<{ id: number; code: string; name: string }>>(
        'SELECT id, code, name FROM roles ORDER BY name, id',
      ),
      this.dataSource.query<Array<{ role_id: number; code: string }>>(
        `SELECT role_permission.role_id, permission.code
           FROM role_permissions role_permission
           JOIN permissions permission ON permission.id = role_permission.permission_id
          WHERE permission.code = ANY($1::text[])`,
        [MANAGED_PERMISSION_CODES],
      ),
    ]);
    const permissionCodesByRole = new Map<number, string[]>();
    for (const link of links) {
      const current = permissionCodesByRole.get(link.role_id) ?? [];
      current.push(link.code);
      permissionCodesByRole.set(link.role_id, current);
    }
    return {
      permissions: PERMISSION_DEFINITIONS,
      roles: roles.map((role) => ({
        ...role,
        permission_codes: permissionCodesByRole.get(role.id) ?? [],
      })),
    };
  }

  async getRolePermissions(actor: PermissionAdminActor, roleId: number) {
    this.assertAdmin(actor);
    const roles: Array<{ id: number; code: string; name: string }> = await this.dataSource.query(
      'SELECT id, code, name FROM roles WHERE id = $1',
      [roleId],
    );
    if (!roles[0]) throw new NotFoundException('Role not found.');
    const rows: Array<{ code: string }> = await this.dataSource.query(
      `SELECT permission.code
         FROM role_permissions role_permission
         JOIN permissions permission ON permission.id = role_permission.permission_id
        WHERE role_permission.role_id = $1
          AND permission.code = ANY($2::text[])`,
      [roleId, MANAGED_PERMISSION_CODES],
    );
    const granted = new Set(rows.map(({ code }) => code));
    return {
      role: roles[0],
      permissions: PERMISSION_DEFINITIONS.map((permission) => ({
        ...permission,
        granted: granted.has(permission.code),
      })),
    };
  }

  async updateRolePermissions(
    actor: PermissionAdminActor,
    roleId: number,
    permissionCodes: string[],
  ) {
    this.assertAdmin(actor);
    this.validatePermissionCodes(permissionCodes);
    await this.dataSource.transaction(async (manager) => {
      const roles: Array<{ id: number; code: string; name: string }> = await manager.query(
        'SELECT id, code, name FROM roles WHERE id = $1 FOR UPDATE',
        [roleId],
      );
      if (!roles[0]) throw new NotFoundException('Role not found.');
      await this.replaceRolePermissions(manager, actor.user_id, roles[0], permissionCodes);
    });
    return this.getRolePermissions(actor, roleId);
  }

  async updateRoleMatrix(actor: PermissionAdminActor, updates: RolePermissionUpdate[]) {
    this.assertAdmin(actor);
    const submittedIds = updates.map(({ role_id }) => role_id);
    if (new Set(submittedIds).size !== submittedIds.length) {
      throw new BadRequestException('Each role can appear only once in the permission matrix.');
    }
    for (const update of updates) this.validatePermissionCodes(update.permission_codes);

    await this.dataSource.transaction(async (manager) => {
      const roles: Array<{ id: number; code: string; name: string }> = await manager.query(
        'SELECT id, code, name FROM roles ORDER BY id FOR UPDATE',
      );
      if (
        roles.length !== updates.length ||
        roles.some((role) => !submittedIds.includes(role.id))
      ) {
        throw new BadRequestException('The permission matrix must include every current role exactly once.');
      }

      const updatesById = new Map(updates.map((update) => [update.role_id, update]));
      for (const role of roles) {
        await this.replaceRolePermissions(
          manager,
          actor.user_id,
          role,
          updatesById.get(role.id)!.permission_codes,
        );
      }
    });
    return this.getRoleMatrix(actor);
  }

  async getUserOverrides(actor: PermissionAdminActor, userId: string) {
    this.assertAdmin(actor);
    const users: Array<{ id: string; username: string; full_name: string; role_code: string }> =
      await this.dataSource.query(
        `SELECT account.id, account.username, account.full_name, role.code AS role_code
           FROM users account
           JOIN roles role ON role.id = account.role_id
          WHERE account.id = $1`,
        [userId],
      );
    if (!users[0]) throw new NotFoundException('User not found.');
    const overrides: Array<{ code: string; effect: 'ALLOW' | 'DENY' }> = await this.dataSource.query(
      `SELECT permission.code, user_permission.effect
         FROM user_permissions user_permission
         JOIN permissions permission ON permission.id = user_permission.permission_id
        WHERE user_permission.user_id = $1
          AND permission.code = ANY($2::text[])
        ORDER BY permission.code`,
      [userId, MANAGED_PERMISSION_CODES],
    );
    return {
      user: users[0],
      overrides,
      effective_permission_codes: await loadEffectivePermissions(this.dataSource, userId),
    };
  }

  async updateUserOverrides(
    actor: PermissionAdminActor,
    userId: string,
    overrides: UserPermissionOverride[],
  ) {
    this.assertAdmin(actor);
    const codes = overrides.map(({ code }) => code);
    this.validatePermissionCodes(codes);
    if (new Set(codes).size !== codes.length) {
      throw new BadRequestException('Each permission can have only one user override.');
    }
    const managerOverride = overrides.find(({ code }) => code === 'permissions.manage');
    await this.dataSource.transaction(async (manager) => {
      const users: Array<{ id: string; role_code: string }> = await manager.query(
        `SELECT account.id, role.code AS role_code
           FROM users account
           JOIN roles role ON role.id = account.role_id
          WHERE account.id = $1
          FOR UPDATE OF account`,
        [userId],
      );
      if (!users[0]) throw new NotFoundException('User not found.');
      if (users[0].role_code === 'ADMIN' && managerOverride?.effect === 'DENY') {
        throw new BadRequestException('An admin cannot be denied permission-management access.');
      }

      const oldOverrides: Array<{ code: string; effect: 'ALLOW' | 'DENY' }> = await manager.query(
        `SELECT permission.code, user_permission.effect
           FROM user_permissions user_permission
           JOIN permissions permission ON permission.id = user_permission.permission_id
          WHERE user_permission.user_id = $1
            AND permission.code = ANY($2::text[])
          ORDER BY permission.code`,
        [userId, MANAGED_AND_LEGACY_PERMISSION_CODES],
      );
      await manager.query(
        `DELETE FROM user_permissions user_permission
          USING permissions permission
          WHERE user_permission.permission_id = permission.id
            AND user_permission.user_id = $1
            AND permission.code = ANY($2::text[])`,
        [userId, MANAGED_AND_LEGACY_PERMISSION_CODES],
      );
      for (const override of overrides) {
        const permissions: Array<{ id: number }> = await manager.query(
          'SELECT id FROM permissions WHERE code = $1',
          [override.code],
        );
        if (!permissions[0]) throw new BadRequestException(`Unknown permission code: ${override.code}`);
        await manager.query(
          `INSERT INTO user_permissions (user_id, permission_id, effect, updated_by, updated_at)
           VALUES ($1, $2, $3, $4, NOW())`,
          [userId, permissions[0].id, override.effect, actor.user_id],
        );
      }
      await manager.query(
        'UPDATE users SET token_version = token_version + 1 WHERE id = $1',
        [userId],
      );
      await writeUserAdminAudit(manager, {
        actorUserId: actor.user_id,
        targetUserId: userId,
        action: 'USER_PERMISSIONS_UPDATED',
        entityType: 'user_permissions',
        entityId: userId,
        oldData: oldOverrides,
        newData: overrides,
      });
    });
    return this.getUserOverrides(actor, userId);
  }

  private async replaceRolePermissions(
    manager: QueryExecutor,
    actorUserId: string,
    role: { id: number; code: string; name: string },
    permissionCodes: string[],
  ): Promise<void> {
    if (role.code === 'ADMIN' && !permissionCodes.includes('permissions.manage')) {
      throw new BadRequestException('The ADMIN role must retain permission-management access.');
    }
    const oldRows: Array<{ code: string }> = await manager.query(
      `SELECT permission.code
         FROM role_permissions role_permission
         JOIN permissions permission ON permission.id = role_permission.permission_id
        WHERE role_permission.role_id = $1
          AND permission.code = ANY($2::text[])
        ORDER BY permission.code`,
      [role.id, MANAGED_PERMISSION_CODES],
    );
    const oldCodes = oldRows.map(({ code }) => code);
    if (
      oldCodes.length === permissionCodes.length &&
      oldCodes.every((code) => permissionCodes.includes(code))
    ) {
      return;
    }
    const allManagedCodes = [
      ...MANAGED_PERMISSION_CODES,
      ...Object.keys(LEGACY_PERMISSION_ALIASES),
    ];
    await manager.query(
      `DELETE FROM role_permissions role_permission
        USING permissions permission
        WHERE role_permission.permission_id = permission.id
          AND role_permission.role_id = $1
          AND permission.code = ANY($2::text[])`,
      [role.id, allManagedCodes],
    );
    const savedCodes = persistedPermissionCodes(permissionCodes);
    await manager.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, permission.id
         FROM permissions permission
        WHERE permission.code = ANY($2::text[])
       ON CONFLICT (role_id, permission_id) DO NOTHING`,
      [role.id, savedCodes],
    );
    await manager.query(
      'UPDATE users SET token_version = token_version + 1 WHERE role_id = $1',
      [role.id],
    );
    await writeUserAdminAudit(manager, {
      actorUserId,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'role_permissions',
      entityId: role.id,
      oldData: { role_code: role.code, permission_codes: oldCodes },
      newData: { role_code: role.code, permission_codes: permissionCodes },
    });
  }

  private validatePermissionCodes(codes: string[]): void {
    if (new Set(codes).size !== codes.length) {
      throw new BadRequestException('Permission codes must be unique.');
    }
    const invalid = codes.find((code) => !isManagedPermission(code));
    if (invalid) throw new BadRequestException(`Unknown or unmanaged permission code: ${invalid}`);
  }

  private assertAdmin(actor: PermissionAdminActor): void {
    if (actor.role_code !== 'ADMIN') {
      throw new ForbiddenException('Only an admin can manage roles and user permissions.');
    }
  }
}
