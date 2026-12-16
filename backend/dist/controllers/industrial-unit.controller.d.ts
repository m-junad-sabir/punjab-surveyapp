import { IndustrialUnitService, ApproveRejectDto } from '../bll/services/industrial-unit.service';
import type { IndustrialUnitListUser } from '../bll/services/industrial-unit.service';
declare class RejectUnitDto {
    response_id?: string;
    remarks: string;
    section_code?: string;
}
export declare class IndustrialUnitController {
    private readonly unitService;
    constructor(unitService: IndustrialUnitService);
    findAll(user: IndustrialUnitListUser, page?: string, limit?: string, status?: string): Promise<import("../bll/services/industrial-unit.service").IndustrialUnitPage>;
    findOne(id: string, user: IndustrialUnitListUser): Promise<import("../dal/entities/industrial-unit.entity").IndustrialUnit>;
    approve(id: string, body: ApproveRejectDto, user: any): Promise<{
        message: string;
    }>;
    reject(id: string, body: RejectUnitDto, user: any): Promise<{
        message: string;
    }>;
}
export {};
