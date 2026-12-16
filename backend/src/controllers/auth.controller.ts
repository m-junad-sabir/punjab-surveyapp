import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { performance } from 'perf_hooks';
import {
  AuthService,
  RegisterDto,
  LoginDto,
  ChangePasswordDto,
} from '../bll/services/auth.service';
import { RbacGuard } from '../common/guards/rbac.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';

// ─── Request body shapes ──────────────────────────────────────────────────────

interface RegisterBody {
  username: string;
  full_name: string;
  email?: string;
  phone?: string;
  /** Plain-text password — hashed server-side */
  password: string;
  role_code: string;
}

interface LoginBody {
  username: string;
  /** Plain-text password — compared against bcrypt hash server-side */
  password: string;
}

// ─── Controller ───────────────────────────────────────────────────────────────

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * POST /auth/login
   * Public — no guard needed.
   * Returns JWT + user profile on success.
   */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: LoginBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    const startedAt = performance.now();
    const dto: LoginDto = {
      username: body.username,
      password: body.password,
    };
    const result = await this.authService.login(dto);
    response.setHeader(
      'Server-Timing',
      `auth;dur=${(performance.now() - startedAt).toFixed(1)}`,
    );
    return result;
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  async changePassword(
    @CurrentUser() user: { user_id: string },
    @Body() body: ChangePasswordDto,
  ) {
    return this.authService.changePassword(user.user_id, body);
  }

  /**
   * POST /auth/register
   * Requires users.create permission — only an authorized admin can create users.
   */
  @Post('register')
  @UseGuards(RbacGuard)
  @RequirePermissions('users.create')
  async register(
    @CurrentUser() user: { user_id: string },
    @Body() body: RegisterBody,
  ) {
    const dto: RegisterDto = {
      username:  body.username,
      full_name: body.full_name,
      email:     body.email,
      phone:     body.phone,
      password:  body.password,
      role_code: body.role_code,
    };
    return this.authService.register(dto, user.user_id);
  }

  @Get('roles')
  @UseGuards(RbacGuard)
  @RequirePermissions('roles.view')
  async listRoles() {
    return this.authService.listRoles();
  }

  /**
   * GET /auth/users
   * Requires users.view permission — lists user accounts for administration.
   */
  @Get('users')
  @UseGuards(RbacGuard)
  @RequirePermissions('users.view')
  async listUsers() {
    return this.authService.listUsers();
  }

  /**
   * PATCH /auth/users/:id/status
   * Requires users.deactivate — activate or deactivate a user account.
   * Body: { is_active: boolean }
   */
  @Patch('users/:id/status')
  @UseGuards(RbacGuard)
  @RequirePermissions('users.deactivate')
  async setUserStatus(
    @Param('id') userId: string,
    @Body() body: { is_active: boolean },
    @CurrentUser() user: { user_id: string },
  ) {
    return this.authService.setActiveStatus(userId, body.is_active, user.user_id);
  }

  /**
   * GET /auth/me
   * Any authenticated user — returns their own profile from JWT payload.
   */
  @Get('me')
  @UseGuards(RbacGuard)
  async me(@CurrentUser() user: { user_id: string }) {
    return this.authService.getCurrentUser(user.user_id);
  }
}
