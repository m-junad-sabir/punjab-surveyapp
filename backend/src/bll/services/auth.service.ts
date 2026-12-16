import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { User } from '../../dal/entities/user.entity';
import { performance } from 'perf_hooks';
import { loadEffectivePermissions } from '../../common/utils/permissions';
import { writeUserAdminAudit } from '../../common/utils/user-admin-audit';

export interface RegisterDto {
  username: string;
  full_name: string;
  designation?: string;
  email?: string;
  phone?: string;
  password: string;
  role_code: string;
  supervisor_id?: string;
}

export interface LoginDto {
  username: string;
  password: string;
}

export interface ChangePasswordDto {
  current_password: string;
  new_password: string;
}

export interface AssignedDistrict {
  id: number;
  code: string;
  name: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private firstSuccessfulLogin = true;

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,

    @InjectDataSource()
    private readonly dataSource: DataSource,

    private readonly jwtService: JwtService,
  ) {}

  // ── Register ────────────────────────────────────────────────────────────────
  async register(
    dto: RegisterDto,
    actorUserId: string,
  ): Promise<{ message: string; id: string; username: string }> {
    const conditions: object[] = [{ username: dto.username }];
    if (dto.email) conditions.push({ email: dto.email });

    const existing = await this.userRepo.findOne({ where: conditions as any });
    if (existing) throw new ConflictException('Username or email already taken');

    const roles: Array<{ id: number }> = await this.dataSource.query(
      'SELECT id FROM roles WHERE code = $1',
      [dto.role_code.trim().toUpperCase()],
    );
    if (!roles[0]) throw new NotFoundException('Role not found');

    const password_hash = await bcrypt.hash(dto.password, 10);

    const user = this.userRepo.create({
      username:     dto.username.trim(),
      full_name:    dto.full_name.trim(),
      designation:  dto.designation?.trim() ?? null,
      email:        dto.email?.trim()       ?? null,
      phone:        dto.phone?.trim()       ?? null,
      password_hash,
      role_id:      roles[0].id,
      supervisor_id: dto.supervisor_id     ?? null,
      is_active:    true,
    });

    const saved = await this.dataSource.transaction(async (manager) => {
      const created = await manager.getRepository(User).save(user);
      await writeUserAdminAudit(manager, {
        actorUserId,
        targetUserId: created.id,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: created.id,
        newData: {
          username: created.username,
          full_name: created.full_name,
          role_id: created.role_id,
          is_active: created.is_active,
        },
      });
      return created;
    });
    return { message: `User "${saved.username}" created`, id: saved.id, username: saved.username };
  }

  async listRoles(): Promise<Array<{ id: number; code: string; name: string }>> {
    return this.dataSource.query(
      'SELECT id, code, name FROM roles ORDER BY name, id',
    );
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
  ): Promise<{ message: string }> {
    if (!dto || typeof dto.current_password !== 'string' || !dto.current_password) {
      throw new BadRequestException('Current password is required.');
    }
    if (typeof dto.new_password !== 'string' ||
        dto.new_password.trim().length < 8 ||
        Buffer.byteLength(dto.new_password, 'utf8') > 72) {
      throw new BadRequestException('New password must be at least 8 characters and no more than 72 UTF-8 bytes.');
    }
    if (dto.current_password === dto.new_password) {
      throw new BadRequestException('New password must be different from the current password.');
    }

    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user || !(await bcrypt.compare(dto.current_password, user.password_hash))) {
      throw new BadRequestException('Current password is incorrect.');
    }

    const password_hash = await bcrypt.hash(dto.new_password, 10);
    await this.userRepo.update(userId, {
      password_hash,
      must_change_password: false,
      token_version: user.token_version + 1,
    });

    return { message: 'Password changed. Sign in again with your new password.' };
  }

  // ── Login ───────────────────────────────────────────────────────────────────
  async login(dto: LoginDto): Promise<{ access_token: string; user: object }> {
    const lookupStartedAt = performance.now();
    const user = await this.userRepo.findOne({
      where: { username: dto.username },
      relations: ['role'],
    });
    const userLookupMs = performance.now() - lookupStartedAt;

    if (!user || !user.is_active) {
      throw new UnauthorizedException('Invalid credentials or inactive account');
    }

    const passwordMatch = await bcrypt.compare(dto.password, user.password_hash);
    if (!passwordMatch) throw new UnauthorizedException('Invalid credentials');

    // Load permissions by role code
    const permissionsStartedAt = performance.now();
    const permissions = await loadEffectivePermissions(this.dataSource, user.id);
    const permissionsQueryMs = performance.now() - permissionsStartedAt;
    const districtsStartedAt = performance.now();
    const districts = await this.listAssignedDistricts(user.id);
    const districtsQueryMs = performance.now() - districtsStartedAt;
    const loginWarmth = this.firstSuccessfulLogin ? 'first-after-startup' : 'warm';
    this.firstSuccessfulLogin = false;
    this.logger.log(
      `${loginWarmth} login database query timings: user lookup=${userLookupMs.toFixed(1)} ms, permissions=${permissionsQueryMs.toFixed(1)} ms, districts=${districtsQueryMs.toFixed(1)} ms.`,
    );
    const payload = {
      sub:       user.id,
      user_id:   user.id,           // kept for frontend compatibility
      username:  user.username,
      full_name: user.full_name,
      role_id:   user.role_id,
      role_code: user.role?.code ?? '',
      role_name: user.role?.name ?? '',
      permissions,
      tv:        user.token_version,
    };

    return {
      access_token: this.jwtService.sign(payload),
      user: {
        user_id:   user.id,
        username:  user.username,
        full_name: user.full_name,
        role_code: user.role?.code ?? '',
        role_name: user.role?.name ?? '',
        permissions,
        districts,
        must_change_password: user.must_change_password,
      },
    };
  }

  async getCurrentUser(userId: string): Promise<object> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['role'],
    });
    if (!user || !user.is_active) {
      throw new UnauthorizedException('User account is inactive or no longer exists.');
    }

    const [permissions, districts] = await Promise.all([
      loadEffectivePermissions(this.dataSource, user.id),
      this.listAssignedDistricts(user.id),
    ]);

    return {
      user_id: user.id,
      username: user.username,
      full_name: user.full_name,
      role_code: user.role?.code ?? '',
      role_name: user.role?.name ?? '',
      permissions,
      districts,
      must_change_password: user.must_change_password,
    };
  }

  private listAssignedDistricts(userId: string): Promise<AssignedDistrict[]> {
    return this.dataSource.query(
      `SELECT DISTINCT district.id, district.code, district.name
         FROM user_district_assignments assignment
         JOIN districts district ON district.id = assignment.district_id
        WHERE assignment.user_id = $1
          AND assignment.is_active
        ORDER BY district.name, district.id`,
      [userId],
    );
  }

  // ── List users (admin) ───────────────────────────────────────────────────────
  async listUsers(): Promise<object[]> {
    const users = await this.userRepo.find({
      relations: ['role'],
      order: { created_at: 'DESC' },
    });

    return users.map((u) => ({
      user_id:      u.id,
      username:     u.username,
      full_name:    u.full_name,
      designation:  u.designation,
      email:        u.email,
      phone:        u.phone,
      role_id:      u.role_id,
      role_name:    u.role?.name,
      is_active:    u.is_active,
      created_at:   u.created_at,
    }));
  }

  // ── Toggle active status ─────────────────────────────────────────────────────
  async setActiveStatus(
    userId: string,
    isActive: boolean,
    actorUserId: string,
  ): Promise<{ message: string }> {
    return this.dataSource.transaction(async (manager) => {
      const rows: Array<{ id: string; username: string; is_active: boolean }> = await manager.query(
        'SELECT id, username, is_active FROM users WHERE id = $1 FOR UPDATE',
        [userId],
      );
      const user = rows[0];
      if (!user) throw new NotFoundException('User not found');
      if (user.is_active === isActive) {
        return { message: `User "${user.username}" is already ${isActive ? 'active' : 'deactivated'}` };
      }

      await manager.query(
        `UPDATE users
            SET is_active = $1,
                deactivated_at = CASE WHEN $1 THEN NULL ELSE NOW() END,
                token_version = token_version + 1
          WHERE id = $2`,
        [isActive, userId],
      );
      await writeUserAdminAudit(manager, {
        actorUserId,
        targetUserId: userId,
        action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        entityType: 'user',
        entityId: userId,
        oldData: { is_active: user.is_active },
        newData: { is_active: isActive },
      });
      return { message: `User "${user.username}" ${isActive ? 'activated' : 'deactivated'}` };
    });
  }
}
