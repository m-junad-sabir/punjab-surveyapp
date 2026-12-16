import { Repository, DataSource } from 'typeorm';
import { SurveyResponse } from '../../dal/entities/survey-response.entity';
import { PhotoService } from './photo.service';
export interface AnswerPayload {
    question_id: number;
    answer_value: any;
}
export interface SyncPayload {
    device_id: string;
    user_id: string;
    responses: Array<{
        response_id: string;
        form_id: number;
        unit_id?: string;
        gps_lat?: number;
        gps_lng?: number;
        gps_accuracy_m?: number;
        started_at: string;
        submitted_at: string;
        answers: AnswerPayload[];
    }>;
}
export interface SyncItemResult {
    response_id: string;
    status: 'synced' | 'duplicate_flagged' | 'already_synced' | 'failed';
    is_duplicate: boolean;
    message: string;
    revision?: number;
    response_code: string | null;
    unit_code: string | null;
    unit_code_pending_reason: string | null;
}
export declare class SyncService {
    private readonly responseRepo;
    private readonly dataSource;
    private readonly photoService;
    constructor(responseRepo: Repository<SurveyResponse>, dataSource: DataSource, photoService: PhotoService);
    getReturnedResponse(responseId: string, surveyorId: string): Promise<{
        response_id: string;
        unit_id: string;
        unit_name: string;
        response_code: string;
        unit_code: string;
        form_id: number;
        device_id: string;
        gps_lat: number;
        gps_lng: number;
        gps_accuracy_m: number;
        started_at: string;
        submitted_at: string;
        revision: number;
        rejection_reason: string;
        rejected_by_name: string;
        rejected_at: string;
        rejection_section_code: string;
        answers: AnswerPayload[];
    }>;
    validateInputValues(responses: SyncPayload['responses']): Promise<void>;
    syncBatch(payload: SyncPayload): Promise<{
        sync_id: number;
        status: string;
        results: SyncItemResult[];
    }>;
    private resolveSurveyorAssignment;
}
