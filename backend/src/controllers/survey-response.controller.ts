import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SurveyResponseService } from '../bll/services/survey-response.service';
import { RbacGuard } from '../common/guards/rbac.guard';
import { CurrentUser } from '../common/decorators/user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';

@Controller('surveys')
@UseGuards(RbacGuard)
export class SurveyResponseController {
  constructor(private readonly responseService: SurveyResponseService) {}

  @Get('returned')
  @RequirePermissions('surveys.view_own')
  async returned(@CurrentUser() user: any) {
    return this.responseService.listReturnedForSurveyor(user.user_id);
  }

  /**
   * GET /surveys/mine?status=CONFIRMED&page=1
   * The signed-in user's approved surveys, newest approval first, 10 per page.
   */
  @Get('mine')
  @RequirePermissions('surveys.view_own')
  async mine(
    @CurrentUser() user: any,
    @Query('status') status = 'CONFIRMED',
    @Query('page') page?: string,
  ) {
    if (status.toUpperCase() !== 'CONFIRMED') {
      throw new BadRequestException('Only status=CONFIRMED is supported.');
    }
    return this.responseService.listApprovedForSurveyor(user.user_id, page);
  }
}
