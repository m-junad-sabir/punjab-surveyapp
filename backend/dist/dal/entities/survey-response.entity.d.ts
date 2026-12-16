export declare class SurveyResponse {
    id: string;
    response_code: string | null;
    form_id: number;
    unit_id: string;
    surveyor_id: string;
    district_id: number | null;
    device_id: string;
    gps_lat: number;
    gps_lng: number;
    gps_accuracy_m: number;
    status: string;
    revision: number;
    rejection_reason: string | null;
    rejected_by: string | null;
    rejected_at: Date | null;
    assigned_supervisor_id: string | null;
    rejection_section_code: string | null;
    answers_snapshot: Array<{
        question_id: number;
        answer_value: unknown;
    }> | null;
    sync_status: string;
    started_at: Date;
    completed_at: Date;
    submitted_at: Date;
    confirmed_by: string;
    confirmed_at: Date;
    synced_at: Date;
    app_version: string;
}
