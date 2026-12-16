import type { Request, Response } from 'express';
import { SurveyFormService } from '../bll/services/survey-form.service';
export declare class SurveyFormController {
    private readonly formService;
    constructor(formService: SurveyFormService);
    getActiveForm(request: Request, response: Response): Promise<void>;
}
