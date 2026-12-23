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
Object.defineProperty(exports, "__esModule", { value: true });
exports.IndustrialUnitService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const industrial_unit_entity_1 = require("../../dal/entities/industrial-unit.entity");
const district_scope_1 = require("../../common/utils/district-scope");
const notifications_1 = require("../../common/utils/notifications");
const UNIT_PAGE_SIZE = 50;
const MAX_UNIT_PAGE_SIZE = 100;
const UNIT_STATUSES = ['PENDING', 'CONFIRMED', 'RETURNED', 'REJECTED'];
let IndustrialUnitService = class IndustrialUnitService {
    constructor(unitRepo, dataSource) {
        this.unitRepo = unitRepo;
        this.dataSource = dataSource;
    }
    async findAll(user, rawPage, rawLimit, rawStatus, rawSearch) {
        const page = this.parsePositiveInteger(rawPage, 1, 'page');
        const limit = this.parsePositiveInteger(rawLimit, UNIT_PAGE_SIZE, 'limit', MAX_UNIT_PAGE_SIZE);
        const status = rawStatus?.trim().toUpperCase();
        if (status && !UNIT_STATUSES.includes(status)) {
            throw new common_1.BadRequestException(`Unsupported industrial-unit status: ${rawStatus}`);
        }
        const search = rawSearch?.trim();
        if (search && search.length > 100) {
            throw new common_1.BadRequestException('Search must be 100 characters or fewer.');
        }
        const districtIds = await this.assignedDistrictIds(user);
        const ownerScope = this.canViewAllUnits(user) ? {} : { created_by: user.user_id };
        const matchingIds = search
            ? await this.dataSource.query(`SELECT unit.id
           FROM industrial_units unit
          WHERE unit.unit_code ILIKE $1
             OR EXISTS (
               SELECT 1 FROM survey_responses response
                WHERE response.unit_id = unit.id
                  AND response.response_code ILIKE $1
             )`, [`%${search}%`])
            : null;
        const where = {
            ...ownerScope,
            ...(districtIds === null ? {} : { district_id: (0, typeorm_2.In)(districtIds) }),
            ...(status ? { approval_status: status } : {}),
            ...(matchingIds ? { id: (0, typeorm_2.In)(matchingIds.map(({ id }) => id)) } : {}),
        };
        let units;
        let total;
        if (matchingIds && matchingIds.length === 0) {
            units = [];
            total = 0;
        }
        else {
            [units, total] = await this.unitRepo.findAndCount({
                where,
                order: { created_at: 'DESC', id: 'DESC' },
                skip: (page - 1) * limit,
                take: limit,
            });
        }
        const responseCodes = units.length
            ? await this.dataSource.query(`SELECT DISTINCT ON (response.unit_id)
                response.unit_id, response.response_code
           FROM survey_responses response
          WHERE response.unit_id = ANY($1::uuid[])
            AND response.response_code IS NOT NULL
          ORDER BY response.unit_id,
                   COALESCE(response.submitted_at, response.started_at) DESC,
                   response.id DESC`, [units.map((unit) => unit.id)])
            : [];
        const responseCodeByUnit = new Map(responseCodes.map(({ unit_id, response_code }) => [unit_id, response_code]));
        const items = units.map((unit) => ({
            ...unit,
            response_code: responseCodeByUnit.get(unit.id) ?? null,
        }));
        const pendingCount = await this.unitRepo.count({
            where: {
                ...ownerScope,
                ...(districtIds === null ? {} : { district_id: (0, typeorm_2.In)(districtIds) }),
                approval_status: 'PENDING',
            },
        });
        return {
            items,
            page,
            limit,
            total,
            total_pages: Math.ceil(total / limit),
            pending_count: pendingCount,
        };
    }
    parsePositiveInteger(value, defaultValue, name, max) {
        if (value === undefined)
            return defaultValue;
        const parsed = Number(value);
        if (!Number.isInteger(parsed) || parsed < 1 || (max !== undefined && parsed > max)) {
            const range = max === undefined ? 'a positive integer' : `an integer between 1 and ${max}`;
            throw new common_1.BadRequestException(`${name} must be ${range}.`);
        }
        return parsed;
    }
    async findOne(unitId, user) {
        const districtIds = user ? await this.assignedDistrictIds(user) : null;
        const where = {
            id: unitId,
            ...(user && !this.canViewAllUnits(user) ? { created_by: user.user_id } : {}),
            ...(districtIds === null ? {} : { district_id: (0, typeorm_2.In)(districtIds) }),
        };
        const unit = await this.unitRepo.findOne({ where });
        if (!unit)
            throw new common_1.NotFoundException(`Industrial unit ${unitId} not found`);
        const responseRows = await this.dataSource.query(`SELECT response_code
         FROM survey_responses
        WHERE unit_id = $1 AND response_code IS NOT NULL
        ORDER BY COALESCE(submitted_at, started_at) DESC, id DESC
        LIMIT 1`, [unitId]);
        return { ...unit, response_code: responseRows[0]?.response_code ?? null };
    }
    canViewAllUnits(user) {
        return user.role_code === 'ADMIN' || user.role_code === 'SUPERVISOR';
    }
    async assignedDistrictIds(user) {
        if (user.role_code === 'ADMIN')
            return null;
        const scope = (0, district_scope_1.scopeByDistricts)(user, 'district.id');
        const rows = await this.dataSource.query(`SELECT district.id
         FROM districts district
        WHERE ${scope.where}`, scope.parameters);
        return rows.map(({ id }) => id);
    }
    async approveUnit(unitId, actor, dto = {}) {
        const supervisorId = actor.user_id;
        return this.dataSource.transaction(async (manager) => {
            const scope = (0, district_scope_1.scopeByDistricts)(actor, 'unit.district_id', 2);
            const units = await manager.query(`SELECT unit.id, unit.name, unit.approval_status
           FROM industrial_units unit
          WHERE unit.id = $1
            AND ${scope.where}
          FOR UPDATE`, [unitId, ...scope.parameters]);
            const unit = units[0];
            if (!unit)
                throw new common_1.NotFoundException(`Industrial unit ${unitId} not found`);
            if (unit.approval_status !== 'PENDING') {
                throw new common_1.BadRequestException('Only pending industrial units can be approved.');
            }
            const responses = await manager.query(`SELECT response.id, response.revision, response.surveyor_id, response.response_code
           FROM survey_responses response
           JOIN industrial_units unit ON unit.id = response.unit_id
          WHERE response.unit_id = $1
            AND response.district_id = unit.district_id
            AND response.status IN ('PENDING_CONFIRMATION', 'SUBMITTED')
            AND ($2::uuid IS NULL OR response.id = $2)
            AND ${(0, district_scope_1.scopeByDistricts)(actor, 'response.district_id', 3).where}
          FOR UPDATE`, [
                unitId,
                dto.response_id ?? null,
                ...(0, district_scope_1.scopeByDistricts)(actor, 'response.district_id', 3).parameters,
            ]);
            if (dto.response_id && !responses.length) {
                throw new common_1.NotFoundException('Pending survey response not found for this industrial unit.');
            }
            await manager.query(`UPDATE industrial_units SET approval_status = 'CONFIRMED', updated_at = NOW()
          WHERE id = $1`, [unitId]);
            for (const response of responses) {
                await manager.query(`UPDATE survey_responses
              SET status = 'CONFIRMED', confirmed_by = $1, confirmed_at = NOW(),
                  rejection_reason = NULL, rejected_by = NULL, rejected_at = NULL,
                  rejection_section_code = NULL
            WHERE id = $2`, [supervisorId, response.id]);
                await manager.query(`INSERT INTO unit_approval_log
             (unit_id, action, acted_by, response_id, remarks, revision, acted_at)
           VALUES ($1, 'CONFIRMED', $2, $3, $4, $5, NOW())`, [unitId, supervisorId, response.id, dto.remarks ?? null, response.revision]);
                await (0, notifications_1.notifyUsers)(manager, [response.surveyor_id], {
                    type: 'SURVEY_APPROVED',
                    title: response.response_code ? `Survey ${response.response_code} approved` : 'Survey approved',
                    body: `"${unit.name}" was approved.`,
                    entity_type: 'survey_response',
                    entity_id: response.id,
                });
            }
            if (!responses.length) {
                await manager.query(`INSERT INTO unit_approval_log
             (unit_id, action, acted_by, response_id, remarks, revision, acted_at)
           VALUES ($1, 'CONFIRMED', $2, NULL, $3, 1, NOW())`, [unitId, supervisorId, dto.remarks ?? null]);
            }
            return { message: `Unit "${unit.name}" approved.` };
        });
    }
    async rejectUnit(unitId, actor, dto = {}) {
        const supervisorId = actor.user_id;
        const reason = typeof dto?.remarks === 'string' ? dto.remarks.trim() : '';
        if (reason.length < 10) {
            throw new common_1.BadRequestException('A rejection reason of at least 10 characters is required.');
        }
        if (dto.section_code && !/^[A-L]$/.test(dto.section_code)) {
            throw new common_1.BadRequestException('Section code must be a valid survey section.');
        }
        return this.dataSource.transaction(async (manager) => {
            const scope = (0, district_scope_1.scopeByDistricts)(actor, 'unit.district_id', 2);
            const units = await manager.query(`SELECT unit.id, unit.name, unit.approval_status
           FROM industrial_units unit
          WHERE unit.id = $1
            AND ${scope.where}
          FOR UPDATE`, [unitId, ...scope.parameters]);
            const unit = units[0];
            if (!unit)
                throw new common_1.NotFoundException(`Industrial unit ${unitId} not found`);
            if (unit.approval_status !== 'PENDING') {
                throw new common_1.BadRequestException('Only pending industrial units can be returned.');
            }
            const responses = await manager.query(`SELECT response.id, response.revision, response.surveyor_id, response.response_code
           FROM survey_responses response
           JOIN industrial_units unit ON unit.id = response.unit_id
          WHERE response.unit_id = $1
            AND response.district_id = unit.district_id
            AND response.status IN ('PENDING_CONFIRMATION', 'SUBMITTED')
            AND ($2::uuid IS NULL OR response.id = $2)
            AND ${(0, district_scope_1.scopeByDistricts)(actor, 'response.district_id', 3).where}
          FOR UPDATE`, [
                unitId,
                dto.response_id ?? null,
                ...(0, district_scope_1.scopeByDistricts)(actor, 'response.district_id', 3).parameters,
            ]);
            if (dto.response_id && !responses.length) {
                throw new common_1.NotFoundException('Pending survey response not found for this industrial unit.');
            }
            await manager.query(`UPDATE industrial_units SET approval_status = 'RETURNED', updated_at = NOW()
          WHERE id = $1`, [unitId]);
            for (const response of responses) {
                await manager.query(`UPDATE survey_responses
              SET status = 'REJECTED', rejection_reason = $1, rejected_by = $2,
                  rejected_at = NOW(), rejection_section_code = $3,
                  confirmed_by = NULL, confirmed_at = NULL
            WHERE id = $4`, [reason, supervisorId, dto.section_code ?? null, response.id]);
                await manager.query(`INSERT INTO unit_approval_log
             (unit_id, action, acted_by, response_id, remarks, revision, section_code, acted_at)
           VALUES ($1, 'REJECTED', $2, $3, $4, $5, $6, NOW())`, [unitId, supervisorId, response.id, reason, response.revision, dto.section_code ?? null]);
                await (0, notifications_1.notifyUsers)(manager, [response.surveyor_id], {
                    type: 'SURVEY_REJECTED',
                    title: response.response_code ? `Survey ${response.response_code} returned` : 'Survey returned',
                    body: `"${unit.name}": ${reason}`,
                    entity_type: 'survey_response',
                    entity_id: response.id,
                });
            }
            if (!responses.length) {
                await manager.query(`INSERT INTO unit_approval_log
             (unit_id, action, acted_by, response_id, remarks, revision, section_code, acted_at)
           VALUES ($1, 'REJECTED', $2, NULL, $3, 1, $4, NOW())`, [unitId, supervisorId, reason, dto.section_code ?? null]);
            }
            return { message: `Unit "${unit.name}" returned for revision.` };
        });
    }
};
exports.IndustrialUnitService = IndustrialUnitService;
exports.IndustrialUnitService = IndustrialUnitService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(industrial_unit_entity_1.IndustrialUnit)),
    __param(1, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.DataSource])
], IndustrialUnitService);
//# sourceMappingURL=industrial-unit.service.js.map