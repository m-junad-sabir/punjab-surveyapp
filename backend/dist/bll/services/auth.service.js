"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AuthService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const jwt_1 = require("@nestjs/jwt");
const bcrypt = require("bcrypt");
const user_entity_1 = require("../../dal/entities/user.entity");
const perf_hooks_1 = require("perf_hooks");
const permissions_1 = require("../../common/utils/permissions");
const user_admin_audit_1 = require("../../common/utils/user-admin-audit");
let AuthService = AuthService_1 = class AuthService {
    constructor(userRepo, dataSource, jwtService) {
        this.userRepo = userRepo;
        this.dataSource = dataSource;
        this.jwtService = jwtService;
        this.logger = new common_1.Logger(AuthService_1.name);
        this.firstSuccessfulLogin = true;
    }
    async register(dto, actorUserId) {
        const conditions = [{ username: dto.username }];
        if (dto.email)
            conditions.push({ email: dto.email });
        const existing = await this.userRepo.findOne({ where: conditions });
        if (existing)
            throw new common_1.ConflictException('Username or email already taken');
        const roles = await this.dataSource.query('SELECT id FROM roles WHERE code = $1', [dto.role_code.trim().toUpperCase()]);
        if (!roles[0])
            throw new common_1.NotFoundException('Role not found');
        const password_hash = await bcrypt.hash(dto.password, 10);
        const user = this.userRepo.create({
            username: dto.username.trim(),
            full_name: dto.full_name.trim(),
            designation: dto.designation?.trim() ?? null,
            email: dto.email?.trim() ?? null,
            phone: dto.phone?.trim() ?? null,
            password_hash,
            role_id: roles[0].id,
            supervisor_id: dto.supervisor_id ?? null,
            is_active: true,
        });
        const saved = await this.dataSource.transaction(async (manager) => {
            const created = await manager.getRepository(user_entity_1.User).save(user);
            await (0, user_admin_audit_1.writeUserAdminAudit)(manager, {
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
    async listRoles() {
        return this.dataSource.query('SELECT id, code, name FROM roles ORDER BY name, id');
    }
    async changePassword(userId, dto) {
        if (!dto || typeof dto.current_password !== 'string' || !dto.current_password) {
            throw new common_1.BadRequestException('Current password is required.');
        }
        if (typeof dto.new_password !== 'string' ||
            dto.new_password.trim().length < 8 ||
            Buffer.byteLength(dto.new_password, 'utf8') > 72) {
            throw new common_1.BadRequestException('New password must be at least 8 characters and no more than 72 UTF-8 bytes.');
        }
        if (dto.current_password === dto.new_password) {
            throw new common_1.BadRequestException('New password must be different from the current password.');
        }
        const user = await this.userRepo.findOne({ where: { id: userId } });
        if (!user || !(await bcrypt.compare(dto.current_password, user.password_hash))) {
            throw new common_1.BadRequestException('Current password is incorrect.');
        }
        const password_hash = await bcrypt.hash(dto.new_password, 10);
        await this.userRepo.update(userId, {
            password_hash,
            must_change_password: false,
            token_version: user.token_version + 1,
        });
        return { message: 'Password changed. Sign in again with your new password.' };
    }
    async login(dto) {
        const lookupStartedAt = perf_hooks_1.performance.now();
        const user = await this.userRepo.findOne({
            where: { username: dto.username },
            relations: ['role'],
        });
        const userLookupMs = perf_hooks_1.performance.now() - lookupStartedAt;
        if (!user || !user.is_active) {
            throw new common_1.UnauthorizedException('Invalid credentials or inactive account');
        }
        const passwordMatch = await bcrypt.compare(dto.password, user.password_hash);
        if (!passwordMatch)
            throw new common_1.UnauthorizedException('Invalid credentials');
        const permissionsStartedAt = perf_hooks_1.performance.now();
        const permissions = await (0, permissions_1.loadEffectivePermissions)(this.dataSource, user.id);
        const permissionsQueryMs = perf_hooks_1.performance.now() - permissionsStartedAt;
        const districtsStartedAt = perf_hooks_1.performance.now();
        const districts = await this.listAssignedDistricts(user.id);
        const districtsQueryMs = perf_hooks_1.performance.now() - districtsStartedAt;
        const loginWarmth = this.firstSuccessfulLogin ? 'first-after-startup' : 'warm';
        this.firstSuccessfulLogin = false;
        this.logger.log(`${loginWarmth} login database query timings: user lookup=${userLookupMs.toFixed(1)} ms, permissions=${permissionsQueryMs.toFixed(1)} ms, districts=${districtsQueryMs.toFixed(1)} ms.`);
        const payload = {
            sub: user.id,
            user_id: user.id,
            username: user.username,
            full_name: user.full_name,
            role_id: user.role_id,
            role_code: user.role?.code ?? '',
            role_name: user.role?.name ?? '',
            permissions,
            tv: user.token_version,
        };
        return {
            access_token: this.jwtService.sign(payload),
            user: {
                user_id: user.id,
                username: user.username,
                full_name: user.full_name,
                role_code: user.role?.code ?? '',
                role_name: user.role?.name ?? '',
                permissions,
                districts,
                must_change_password: user.must_change_password,
            },
        };
    }
    async getCurrentUser(userId) {
        const user = await this.userRepo.findOne({
            where: { id: userId },
            relations: ['role'],
        });
        if (!user || !user.is_active) {
            throw new common_1.UnauthorizedException('User account is inactive or no longer exists.');
        }
        const [permissions, districts] = await Promise.all([
            (0, permissions_1.loadEffectivePermissions)(this.dataSource, user.id),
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
    listAssignedDistricts(userId) {
        return this.dataSource.query(`SELECT DISTINCT district.id, district.code, district.name
         FROM user_district_assignments assignment
         JOIN districts district ON district.id = assignment.district_id
        WHERE assignment.user_id = $1
          AND assignment.is_active
        ORDER BY district.name, district.id`, [userId]);
    }
    async listUsers() {
        const users = await this.userRepo.find({
            relations: ['role'],
            order: { created_at: 'DESC' },
        });
        return users.map((u) => ({
            user_id: u.id,
            username: u.username,
            full_name: u.full_name,
            designation: u.designation,
            email: u.email,
            phone: u.phone,
            role_id: u.role_id,
            role_name: u.role?.name,
            is_active: u.is_active,
            created_at: u.created_at,
        }));
    }
    async setActiveStatus(userId, isActive, actorUserId) {
        return this.dataSource.transaction(async (manager) => {
            const rows = await manager.query('SELECT id, username, is_active FROM users WHERE id = $1 FOR UPDATE', [userId]);
            const user = rows[0];
            if (!user)
                throw new common_1.NotFoundException('User not found');
            if (user.is_active === isActive) {
                return { message: `User "${user.username}" is already ${isActive ? 'active' : 'deactivated'}` };
            }
            await manager.query(`UPDATE users
            SET is_active = $1,
                deactivated_at = CASE WHEN $1 THEN NULL ELSE NOW() END,
                token_version = token_version + 1
          WHERE id = $2`, [isActive, userId]);
            await (0, user_admin_audit_1.writeUserAdminAudit)(manager, {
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
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = AuthService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(user_entity_1.User)),
    __param(1, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.DataSource,
        jwt_1.JwtService])
], AuthService);
//# sourceMappingURL=auth.service.js.map