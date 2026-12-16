import { Response } from 'express';
import { SyncService } from '../bll/services/sync.service';
import { PhotoService } from '../bll/services/photo.service';
import { SyncBatchDto, SyncPhotoDto } from './sync.dto';
export declare class SyncController {
    private readonly syncService;
    private readonly photoService;
    constructor(syncService: SyncService, photoService: PhotoService);
    uploadPhoto(file: {
        buffer: Buffer;
        mimetype: string;
        size: number;
    } | undefined, body: SyncPhotoDto, user: any): Promise<{
        photo_id: string;
        status: "uploaded" | "already_uploaded";
    }>;
    syncBatch(body: SyncBatchDto, user: any): Promise<{
        sync_id: number;
        status: string;
        results: import("../bll/services/sync.service").SyncItemResult[];
    }>;
    getReturnedResponse(id: string, user: any): Promise<{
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
        answers: import("../bll/services/sync.service").AnswerPayload[];
    }>;
}
export declare class AttachmentController {
    private readonly photoService;
    constructor(photoService: PhotoService);
    listUnitAttachments(unitId: string, user: any): Promise<any>;
    getAttachment(id: string, user: any, response: Response): Promise<void>;
}
