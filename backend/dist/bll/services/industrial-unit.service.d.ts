import { Repository, DataSource } from 'typeorm';
import { IndustrialUnit } from '../../dal/entities/industrial-unit.entity';
import { DistrictScopeUser } from '../../common/utils/district-scope';
export interface ApproveRejectDto {
    response_id?: string;
    remarks?: string;
    section_code?: string;
}
export interface IndustrialUnitListUser extends DistrictScopeUser {
    permissions?: string[];
}
export interface IndustrialUnitPage {
    items: IndustrialUnitListItem[];
    page: number;
    limit: number;
    total: number;
    total_pages: number;
    pending_count: number;
}
export interface IndustrialUnitListItem extends IndustrialUnit {
    response_code: string | null;
}
export declare class IndustrialUnitService {
    private readonly unitRepo;
    private readonly dataSource;
    constructor(unitRepo: Repository<IndustrialUnit>, dataSource: DataSource);
    findAll(user: IndustrialUnitListUser, rawPage?: string, rawLimit?: string, rawStatus?: string, rawSearch?: string): Promise<IndustrialUnitPage>;
    private parsePositiveInteger;
    findOne(unitId: string, user?: IndustrialUnitListUser): Promise<IndustrialUnitListItem>;
    private canViewAllUnits;
    private assignedDistrictIds;
    approveUnit(unitId: string, actor: IndustrialUnitListUser, dto?: ApproveRejectDto): Promise<{
        message: string;
    }>;
    rejectUnit(unitId: string, actor: IndustrialUnitListUser, dto?: ApproveRejectDto): Promise<{
        message: string;
    }>;
}
