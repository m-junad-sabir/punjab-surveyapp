import type { Response } from 'express';
import { AuthService, ChangePasswordDto } from '../bll/services/auth.service';
interface RegisterBody {
    username: string;
    full_name: string;
    email?: string;
    phone?: string;
    password: string;
    role_code: string;
}
interface LoginBody {
    username: string;
    password: string;
}
export declare class AuthController {
    private readonly authService;
    constructor(authService: AuthService);
    login(body: LoginBody, response: Response): Promise<{
        access_token: string;
        user: object;
    }>;
    changePassword(user: {
        user_id: string;
    }, body: ChangePasswordDto): Promise<{
        message: string;
    }>;
    register(user: {
        user_id: string;
    }, body: RegisterBody): Promise<{
        message: string;
        id: string;
        username: string;
    }>;
    listRoles(): Promise<{
        id: number;
        code: string;
        name: string;
    }[]>;
    listUsers(): Promise<object[]>;
    setUserStatus(userId: string, body: {
        is_active: boolean;
    }, user: {
        user_id: string;
    }): Promise<{
        message: string;
    }>;
    me(user: {
        user_id: string;
    }): Promise<object>;
}
export {};
