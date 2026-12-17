import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import {
  IndustrialUnitService,
  ApproveRejectDto,
} from '../bll/services/industrial-unit.service';
import type { IndustrialUnitListUser } from '../bll/services/industrial-unit.service';
import { RbacGuard } from '../common/guards/rbac.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';

class RejectUnitDto {
  @IsOptional()
  @IsUUID()
  response_id?: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  remarks: string;

  @IsOptional()
  @IsIn(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'])
  section_code?: string;
}

@Controller('industrial-units')
@UseGuards(RbacGuard)
export class IndustrialUnitController {
  constructor(private readonly unitService: IndustrialUnitService) {}

  /**
   * GET /industrial-units
   * Units are paginated and scoped to the caller's district assignments.
   */
  @Get()
  @RequirePermissions('surveys.view_own')
  async findAll(
    @CurrentUser() user: IndustrialUnitListUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.unitService.findAll(user, page, limit, status, search);
  }

  /**
   * GET /industrial-units/:id
   * Returns a single industrial unit by UUID.
   */
  @Get(':id')
  @RequirePermissions('surveys.view_own')
  async findOne(@Param('id') id: string, @CurrentUser() user: IndustrialUnitListUser) {
    return this.unitService.findOne(id, user);
  }

  /**
   * POST /industrial-units/:id/approve
   * Supervisor approves a unit — sets is_verified=true, status=Active,
   * writes unit_approval_log, and optionally marks the response as synced.
   */
  @Post(':id/approve')
  @RequirePermissions('surveys.approve')
  async approve(
    @Param('id') id: string,
    @Body() body: ApproveRejectDto,
    @CurrentUser() user: any,
  ) {
    return this.unitService.approveUnit(id, user, body);
  }

  /**
   * POST /industrial-units/:id/reject
   * Supervisor rejects a unit — writes unit_approval_log and marks
   * the associated response as rejected.
   */
  @Post(':id/reject')
  @RequirePermissions('surveys.reject')
  @UsePipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  }))
  async reject(
    @Param('id') id: string,
    @Body() body: RejectUnitDto,
    @CurrentUser() user: any,
  ) {
    return this.unitService.rejectUnit(id, user, body);
  }
}
