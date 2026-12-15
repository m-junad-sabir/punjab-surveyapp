import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { IndustrialUnit } from '../../dal/entities/industrial-unit.entity';

export interface ApproveRejectDto {
  response_id?: string;
  remarks?: string;
}

@Injectable()
export class IndustrialUnitService {
  constructor(
    @InjectRepository(IndustrialUnit)
    private readonly unitRepo: Repository<IndustrialUnit>,

    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async findAll(): Promise<IndustrialUnit[]> {
    return this.unitRepo.find({ order: { created_at: 'DESC' } });
  }

  async findOne(unitId: string): Promise<IndustrialUnit> {
    const unit = await this.unitRepo.findOne({ where: { id: unitId } });
    if (!unit) throw new NotFoundException(`Industrial unit ${unitId} not found`);
    return unit;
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
