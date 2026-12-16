export interface DistrictScopeUser {
  user_id: string;
  role_code?: string;
}

export interface DistrictScope {
  where: string;
  parameters: unknown[];
}

export function scopeByDistricts(
  user: DistrictScopeUser,
  districtExpression: string,
  firstParameter = 1,
): DistrictScope {
  if (user.role_code === 'ADMIN') {
    return { where: 'TRUE', parameters: [] };
  }

  const assignmentRole = user.role_code === 'SUPERVISOR'
    ? 'SUPERVISOR'
    : user.role_code === 'SURVEYOR'
      ? 'SURVEYOR'
      : null;
  if (!assignmentRole) return { where: 'FALSE', parameters: [] };

  return {
    where: `EXISTS (
      SELECT 1
        FROM user_district_assignments scoped_assignment
       WHERE scoped_assignment.district_id = ${districtExpression}
         AND scoped_assignment.user_id = $${firstParameter}
         AND scoped_assignment.assignment_role = $${firstParameter + 1}
         AND scoped_assignment.is_active
    )`,
    parameters: [user.user_id, assignmentRole],
  };
}
