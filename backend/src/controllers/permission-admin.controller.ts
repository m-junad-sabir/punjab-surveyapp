import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Put,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';
import { RbacGuard } from '../common/guards/rbac.guard';
import {
  PermissionAdminActor,
  PermissionAdminService,
  UserPermissionOverride,
} from '../bll/services/permission-admin.service';

class RolePermissionUpdateDto {
  @IsInt()
  role_id: number;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permission_codes: string[];
}

class RolePermissionMatrixDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RolePermissionUpdateDto)
  roles: RolePermissionUpdateDto[];
}

class RolePermissionsDto {
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permission_codes: string[];
}

class UserPermissionOverrideDto implements UserPermissionOverride {
  @IsString()
  code: string;

  @IsIn(['ALLOW', 'DENY'])
  effect: 'ALLOW' | 'DENY';
}

class UserPermissionOverridesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UserPermissionOverrideDto)
  overrides: UserPermissionOverrideDto[];
}

@Controller('admin')
@UseGuards(RbacGuard)
@UsePipes(new ValidationPipe({
  whitelist: true,
  transform: true,
  forbidNonWhitelisted: true,
}))
export class PermissionAdminController {
  constructor(private readonly permissionService: PermissionAdminService) {}

  @Get('roles/permissions')
  @RequirePermissions('permissions.manage')
  getRoleMatrix(@CurrentUser() user: PermissionAdminActor) {
    return this.permissionService.getRoleMatrix(user);
  }

  @Put('roles/permissions')
  @RequirePermissions('permissions.manage')
  updateRoleMatrix(
    @CurrentUser() user: PermissionAdminActor,
    @Body() body: RolePermissionMatrixDto,
  ) {
    return this.permissionService.updateRoleMatrix(user, body.roles);
  }

  @Get('roles/:id/permissions')
  @RequirePermissions('permissions.manage')
  getRolePermissions(
    @CurrentUser() user: PermissionAdminActor,
    @Param('id', ParseIntPipe) roleId: number,
  ) {
    return this.permissionService.getRolePermissions(user, roleId);
  }

  @Put('roles/:id/permissions')
  @RequirePermissions('permissions.manage')
  updateRolePermissions(
    @CurrentUser() user: PermissionAdminActor,
    @Param('id', ParseIntPipe) roleId: number,
    @Body() body: RolePermissionsDto,
  ) {
    return this.permissionService.updateRolePermissions(user, roleId, body.permission_codes);
  }

  @Get('users/:id/permissions')
  @RequirePermissions('permissions.manage')
  getUserOverrides(
    @CurrentUser() user: PermissionAdminActor,
    @Param('id', ParseUUIDPipe) userId: string,
  ) {
    return this.permissionService.getUserOverrides(user, userId);
  }

  @Put('users/:id/permissions')
  @RequirePermissions('permissions.manage')
  updateUserOverrides(
    @CurrentUser() user: PermissionAdminActor,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() body: UserPermissionOverridesDto,
  ) {
    return this.permissionService.updateUserOverrides(user, userId, body.overrides);
  }
}
