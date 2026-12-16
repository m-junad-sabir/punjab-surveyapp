import type { Request, Response } from 'express';
import { SurveyFormService } from '../bll/services/survey-form.service';
import { SurveyFormController } from './survey-form.controller';
import { surveyFormEtag } from './survey-form-cache';

describe('SurveyFormController conditional responses', () => {
  const form = { version: 3, sections: [] };
  let controller: SurveyFormController;
  let response: Response;

  beforeEach(() => {
    const formService = {
      getActiveForm: jest.fn().mockResolvedValue(form),
    } as unknown as SurveyFormService;
    controller = new SurveyFormController(formService);
    response = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    } as unknown as Response;
  });

  it('returns the active form and private revalidation headers', async () => {
    await controller.getActiveForm({ headers: {} } as Request, response);

    expect(response.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'private, max-age=0, must-revalidate',
    );
    expect(response.setHeader).toHaveBeenCalledWith('Vary', 'Authorization');
    expect(response.setHeader).toHaveBeenCalledWith('ETag', surveyFormEtag(form));
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(form);
  });

  it('returns 304 without a body when the ETag matches', async () => {
    await controller.getActiveForm({
      headers: { 'if-none-match': surveyFormEtag(form) },
    } as Request, response);

    expect(response.status).toHaveBeenCalledWith(304);
    expect(response.end).toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });
});
