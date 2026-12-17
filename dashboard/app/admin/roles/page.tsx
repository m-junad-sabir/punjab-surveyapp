import RolePermissionsPage from '@/components/role-permissions';
import { PermissionGuard } from '@/components/permission-guard';

export default function AdminRolesPage() {
  return (
    <PermissionGuard perm="page.roles.view">
      <PermissionGuard perm="permissions.manage">
        <RolePermissionsPage />
      </PermissionGuard>
    </PermissionGuard>
  );
}
