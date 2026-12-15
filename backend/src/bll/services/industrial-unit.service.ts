import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { IndustrialUnit } from '../../dal/entities/industrial-unit.entity';

export interface ApproveRejectDto {
  response_id?: string;
  remarks?: string;
}

export interface IndustrialUnitListUser {
  user_id: string;
  permissions?: string[];
}

export interface IndustrialUnitPage {
  items: IndustrialUnit[];
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  pending_count: number;
}

const UNIT_PAGE_SIZE = 50;
const MAX_UNIT_PAGE_SIZE = 100;
const UNIT_STATUSES = ['PENDING', 'CONFIRMED', 'RETURNED', 'REJECTED'] as const;

@Injectable()
export class IndustrialUnitService {
  constructor(
    @InjectRepository(IndustrialUnit)
    private readonly unitRepo: Repository<IndustrialUnit>,

    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async findAll(
    user: IndustrialUnitListUser,
    rawPage?: string,
    rawLimit?: string,
    rawStatus?: string,
  ): Promise<IndustrialUnitPage> {
    const page = this.parsePositiveInteger(rawPage, 1, 'page');
    const limit = this.parsePositiveInteger(rawLimit, UNIT_PAGE_SIZE, 'limit', MAX_UNIT_PAGE_SIZE);
    const status = rawStatus?.trim().toUpperCase();
    if (status && !UNIT_STATUSES.includes(status as typeof UNIT_STATUSES[number])) {
      throw new BadRequestException(`Unsupported industrial-unit status: ${rawStatus}`);
    }

    const ownerScope = this.canViewAllUnits(user) ? {} : { created_by: user.user_id };
    const where = {
      ...ownerScope,
      ...(status ? { approval_status: status } : {}),
    };
    const [items, total] = await this.unitRepo.findAndCount({
      where,
      order: { created_at: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const pendingCount = await this.unitRepo.count({
      where: { ...ownerScope, approval_status: 'PENDING' },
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

  private parsePositiveInteger(
    value: string | undefined,
    defaultValue: number,
    name: string,
    max?: number,
  ): number {
    if (value === undefined) return defaultValue;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || (max !== undefined && parsed > max)) {
      const range = max === undefined ? 'a positive integer' : `an integer between 1 and ${max}`;
      throw new BadRequestException(`${name} must be ${range}.`);
    }
    return parsed;
  }

  async findOne(unitId: string, user?: IndustrialUnitListUser): Promise<IndustrialUnit> {
    const where = user && !this.canViewAllUnits(user)
      ? { id: unitId, created_by: user.user_id }
      : { id: unitId };
    const unit = await this.unitRepo.findOne({ where });
    if (!unit) throw new NotFoundException(`Industrial unit ${unitId} not found`);
    return unit;
  }

  private canViewAllUnits(user: IndustrialUnitListUser): boolean {
    return (user.permissions ?? []).some((permission) =>
      ['SURVEY_CONFIRM', 'SURVEY_VIEW_ALL', 'USER_CREATE'].includes(permission),
    );
  }

  async approveUnit(
    unitId: string,
    supervisorId: string,
    dto: ApproveRejectDto = {},
  ): Promise<{ message: string }> {
    const unit = await this.findOne(unitId);

    await this.unitRepo.update(unitId, { approval_status: 'CONFIRMED' });

    await this.dataSource.query(
      `INSERT INTO unit_approval_log (unit_id, action, acted_by, response_id, remarks, acted_at)
       VALUES ($1, 'CONFIRMED', $2, $3, $4, NOW())`,
      [unitId, supervisorId, dto.response_id ?? null, dto.remarks ?? null],
    );

    await this.setResponseDecision(unitId, 'CONFIRMED', supervisorId, dto.response_id);

    return { message: `Unit "${unit.name}" approved.` };
  }

  async rejectUnit(
    unitId: string,
    supervisorId: string,
    dto: ApproveRejectDto = {},
  ): Promise<{ message: string }> {
    const unit = await this.findOne(unitId);

    await this.unitRepo.update(unitId, { approval_status: 'REJECTED' });

    await this.dataSource.query(
      `INSERT INTO unit_approval_log (unit_id, action, acted_by, response_id, remarks, acted_at)
       VALUES ($1, 'REJECTED', $2, $3, $4, NOW())`,
      [unitId, supervisorId, dto.response_id ?? null, dto.remarks ?? null],
    );

    await this.setResponseDecision(unitId, 'REJECTED', supervisorId, dto.response_id);

    return { message: `Unit "${unit.name}" rejected.` };
  }

  /** Without an explicit response_id, applies the decision to the unit's responses awaiting review. */
  private async setResponseDecision(
    unitId: string,
    status: 'CONFIRMED' | 'REJECTED',
    supervisorId: string,
    responseId?: string,
  ): Promise<void> {
    if (responseId) {
      await this.dataSource.query(
        `UPDATE survey_responses SET status = $1, confirmed_by = $2, confirmed_at = NOW()
          WHERE id = $3 AND unit_id = $4`,
        [status, supervisorId, responseId, unitId],
      );
      return;
    }
    await this.dataSource.query(
      `UPDATE survey_responses SET status = $1, confirmed_by = $2, confirmed_at = NOW()
        WHERE unit_id = $3 AND status = 'PENDING_CONFIRMATION'`,
      [status, supervisorId, unitId],
    );
  }
}
