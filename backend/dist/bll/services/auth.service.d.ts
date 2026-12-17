import { Repository, DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { User } from '../../dal/entities/user.entity';
export interface RegisterDto {
    username: string;
    full_name: string;
    designation?: string;
    email?: string;
    phone?: string;
    password: string;
    role_code: string;
    supervisor_id?: string;
}
export interface LoginDto {
    username: string;
    password: string;
}
export interface ChangePasswordDto {
    current_password: string;
    new_password: string;
}
export interface AssignedDistrict {
    id: number;
    code: string;
    name: string;
}
export declare class AuthService {
    private readonly userRepo;
    private readonly dataSource;
    private readonly jwtService;
    private readonly logger;
    private firstSuccessfulLogin;
    constructor(userRepo: Repository<User>, dataSource: DataSource, jwtService: JwtService);
    register(dto: RegisterDto, actorUserId: string): Promise<{
        message: string;
        id: string;
        username: string;
    }>;
    listRoles(): Promise<Array<{
        id: number;
        code: string;
        name: string;
    }>>;
    changePassword(userId: string, dto: ChangePasswordDto): Promise<{
        message: string;
    }>;
    login(dto: LoginDto): Promise<{
        access_token: string;
        user: object;
    }>;
    getCurrentUser(userId: string): Promise<object>;
    private listAssignedDistricts;
    listUsers(): Promise<object[]>;
    setActiveStatus(userId: string, isActive: boolean, actorUserId: string): Promise<{
        message: string;
    }>;
}
