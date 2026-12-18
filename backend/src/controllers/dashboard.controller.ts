import { Controller, Get, MessageEvent, Query, Sse, UseGuards } from '@nestjs/common';
import { Observable } from 'rxjs';
import { DashboardService, parseSurveyFilters } from '../bll/services/dashboard.service';
import { CurrentUser } from '../common/decorators/user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RbacGuard } from '../common/guards/rbac.guard';

/** Live MIS dashboard data. Every query is limited to the caller's district assignments. */
@Controller('dashboard')
@UseGuards(RbacGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @RequirePermissions('page.dashboard.view')
  summary(@CurrentUser() user: any, @Query('division_id') divisionId?: string) {
    return this.dashboardService.summary(user, parseSurveyFilters({ division_id: divisionId }).division_id);
  }

  @Get('surveys')
  @RequirePermissions('page.dashboard.view')
  surveys(
    @CurrentUser() user: any,
    @Query() query: Record<string, string>,
  ) {
    return this.dashboardService.surveys(user, parseSurveyFilters(query), query.page, query.limit);
  }

  @Get('surveys/export')
  @RequirePermissions('page.dashboard.view', 'export.excel')
  exportSurveys(@CurrentUser() user: any, @Query() query: Record<string, string>) {
    return this.dashboardService.exportSurveys(user, parseSurveyFilters(query));
  }

  /** SSE; EventSource cannot send headers, so the guard also accepts ?access_token=. */
  @Sse('stream')
  @RequirePermissions('page.dashboard.view')
  stream(): Observable<MessageEvent> {
    return this.dashboardService.stream();
  }
}
