import { Controller, Get, HttpStatus, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SurveyFormService } from '../bll/services/survey-form.service';
import { RbacGuard } from '../common/guards/rbac.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ifNoneMatchMatches, surveyFormEtag } from './survey-form-cache';

@Controller('survey-forms')
export class SurveyFormController {
  constructor(private readonly formService: SurveyFormService) {}

  /**
   * GET /survey-forms/active
   * Returns the full active questionnaire — all sections, questions, and
   * skip-logic rules — ready to be cached offline by the PWA.
   * Requires SURVEY_SUBMIT permission (any surveyor/supervisor/admin).
   */
  @Get('active')
  @UseGuards(RbacGuard)
  @RequirePermissions('surveys.submit')
  async getActiveForm(@Req() request: Request, @Res() response: Response): Promise<void> {
    const form = await this.formService.getActiveForm();
    const etag = surveyFormEtag(form);

    response.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    response.setHeader('Vary', 'Authorization');
    response.setHeader('ETag', etag);

    if (ifNoneMatchMatches(request.headers['if-none-match'], etag)) {
      response.status(HttpStatus.NOT_MODIFIED).end();
      return;
    }

    response.status(HttpStatus.OK).json(form);
  }
}
