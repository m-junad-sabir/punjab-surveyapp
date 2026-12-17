import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Min } from 'class-validator';
import {
  AssignmentActor,
  AssignmentRole,
  CreateDistrictAssignment,
  DistrictAssignmentService,
} from '../bll/services/district-assignment.service';
import { CurrentUser } from '../common/decorators/user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RbacGuard } from '../common/guards/rbac.guard';

class CreateAssignmentDto implements CreateDistrictAssignment {
  @IsUUID()
  user_id: string;

  @IsInt()
  @Min(1)
  district_id: number;

  @IsIn(['SUPERVISOR', 'SURVEYOR'])
  assignment_role: AssignmentRole;

  @IsOptional()
  @IsUUID()
  supervisor_id?: string | null;
}

class UpdateAssignmentDto {
  @IsOptional()
  @IsUUID()
  supervisor_id?: string | null;
}

class UpdateAssignmentWithIdDto extends UpdateAssignmentDto {
  @IsString()
  @Matches(/^[1-9]\d*$/)
  assignment_id: string;
}

class AssignmentIdDto {
  @IsString()
  @Matches(/^[1-9]\d*$/)
  assignment_id: string;
}

@Controller('admin')
@UseGuards(RbacGuard)
@UsePipes(new ValidationPipe({
  whitelist: true,
  transform: true,
  forbidNonWhitelisted: true,
}))
export class DistrictAssignmentController {
  constructor(private readonly assignmentService: DistrictAssignmentService) {}

  @Get('assignments')
  @RequirePermissions('assignments.view')
  listAssignments(
    @CurrentUser() user: AssignmentActor,
    @Query('include_inactive') includeInactive?: string,
  ) {
    return this.assignmentService.listAssignments(user, includeInactive === 'true');
  }

  @Post('assignments')
  @RequirePermissions('assignments.create')
  createAssignment(
    @CurrentUser() user: AssignmentActor,
    @Body() body: CreateAssignmentDto,
  ) {
    return this.assignmentService.createAssignment(user, body);
  }

  @Patch('assignments/:id')
  @RequirePermissions('assignments.update')
  updateAssignment(
    @CurrentUser() user: AssignmentActor,
    @Param('id') id: string,
    @Body() body: UpdateAssignmentDto,
  ) {
    return this.assignmentService.updateAssignment(user, id, body);
  }

  @Patch('assignments')
  @RequirePermissions('assignments.update')
  updateAssignmentByBody(
    @CurrentUser() user: AssignmentActor,
    @Body() body: UpdateAssignmentWithIdDto,
  ) {
    return this.assignmentService.updateAssignment(user, body.assignment_id, body);
  }

  @Delete('assignments/:id')
  @RequirePermissions('assignments.delete')
  deactivateAssignment(
    @CurrentUser() user: AssignmentActor,
    @Param('id') id: string,
  ) {
    return this.assignmentService.deactivateAssignment(user, id);
  }

  @Delete('assignments')
  @RequirePermissions('assignments.delete')
  deactivateAssignmentByBody(
    @CurrentUser() user: AssignmentActor,
    @Body() body: AssignmentIdDto,
  ) {
    return this.assignmentService.deactivateAssignment(user, body.assignment_id);
  }

  @Get('districts/:id/team')
  @RequirePermissions('assignments.view')
  getDistrictTeam(
    @CurrentUser() user: AssignmentActor,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.assignmentService.getDistrictTeam(user, id);
  }

  @Get('districts/:id/progress')
  @RequirePermissions('assignments.view')
  getDistrictProgress(
    @CurrentUser() user: AssignmentActor,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.assignmentService.getDistrictProgress(user, id);
  }
}
