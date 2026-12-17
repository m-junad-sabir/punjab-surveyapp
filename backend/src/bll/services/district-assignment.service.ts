import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { DistrictScopeUser, scopeByDistricts } from '../../common/utils/district-scope';
import { writeUserAdminAudit } from '../../common/utils/user-admin-audit';
import { notifyUsers } from '../../common/utils/notifications';

export type AssignmentRole = 'SUPERVISOR' | 'SURVEYOR';

export interface AssignmentActor extends DistrictScopeUser {
  permissions?: string[];
}

export interface CreateDistrictAssignment {
  user_id: string;
  district_id: number;
  assignment_role: AssignmentRole;
  supervisor_id?: string | null;
}

interface QueryExecutor {
  query<T = unknown>(query: string, parameters?: unknown[]): Promise<T>;
}

export interface AssignmentRow {
  id: string;
  user_id: string;
  district_id: number;
  assignment_role: AssignmentRole;
  supervisor_id: string | null;
}

@Injectable()
export class DistrictAssignmentService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listAssignments(actor: AssignmentActor, includeInactive = false) {
    this.assertCanManage(actor, 'assignments.view');
    const scope = scopeByDistricts(actor, 'assignment.district_id');
    return this.dataSource.query(
      `SELECT assignment.id, assignment.user_id, user_account.username,
              user_account.full_name, role.code AS user_role,
              assignment.district_id, district.name AS district_name,
              assignment.assignment_role, assignment.supervisor_id,
              supervisor.full_name AS supervisor_name,
              assignment.assigned_by, assigner.full_name AS assigned_by_name,
              assignment.valid_from, assignment.valid_to, assignment.is_active
         FROM user_district_assignments assignment
         JOIN users user_account ON user_account.id = assignment.user_id
         JOIN roles role ON role.id = user_account.role_id
         JOIN districts district ON district.id = assignment.district_id
         LEFT JOIN users supervisor ON supervisor.id = assignment.supervisor_id
         JOIN users assigner ON assigner.id = assignment.assigned_by
        WHERE ${scope.where}
          ${includeInactive ? '' : 'AND assignment.is_active'}
        ORDER BY district.name, assignment.assignment_role, user_account.full_name`,
      scope.parameters,
    );
  }

  async createAssignment(actor: AssignmentActor, input: CreateDistrictAssignment) {
    this.assertCanManage(actor, 'assignments.create', input.assignment_role);
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.assertDistrictAccessible(actor, input.district_id, manager);
        await this.assertUserRole(input.user_id, input.assignment_role, manager);
        if (input.assignment_role === 'SUPERVISOR' && input.supervisor_id) {
          throw new BadRequestException('Supervisor assignments cannot have a supervisor lead.');
        }
        const supervisorId = input.assignment_role === 'SURVEYOR'
          ? input.supervisor_id ?? null
          : null;
        await this.assertSupervisor(supervisorId, input.district_id, manager);

        const rows: AssignmentRow[] = await manager.query(
          `INSERT INTO user_district_assignments
             (user_id, district_id, assignment_role, supervisor_id, assigned_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, user_id, district_id, assignment_role, supervisor_id`,
          [
            input.user_id,
            input.district_id,
            input.assignment_role,
            supervisorId,
            actor.user_id,
          ],
        );
        await writeUserAdminAudit(manager, {
          actorUserId: actor.user_id,
          targetUserId: input.user_id,
          action: 'DISTRICT_ASSIGNMENT_CREATED',
          entityType: 'user_district_assignment',
          entityId: rows[0].id,
          newData: rows[0],
        });
        await notifyUsers(manager, [input.user_id], {
          type: 'ASSIGNMENT_CHANGED',
          title: 'You were assigned to a district',
          entity_type: 'user_district_assignment',
          entity_id: String(rows[0].id),
        });
        return rows[0];
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This user already has an active assignment in that district.');
      }
      throw error;
    }
  }

  async updateAssignment(
    actor: AssignmentActor,
    assignmentId: string,
    input: { supervisor_id?: string | null },
  ) {
    this.validateAssignmentId(assignmentId);
    this.assertCanManage(actor, 'assignments.update', 'SURVEYOR');
    if (!Object.prototype.hasOwnProperty.call(input, 'supervisor_id')) {
      throw new BadRequestException('Provide supervisor_id to update the district lead.');
    }

    return this.dataSource.transaction(async (manager) => {
      const assignment = await this.findActiveAssignment(actor, assignmentId, manager);
      if (assignment.assignment_role !== 'SURVEYOR') {
        throw new BadRequestException('Only surveyor assignments can have a district lead.');
      }
      const supervisorId = input.supervisor_id ?? null;
      await this.assertSupervisor(supervisorId, assignment.district_id, manager);
      if (assignment.supervisor_id === supervisorId) {
        return { id: assignment.id, supervisor_id: supervisorId };
      }
      await manager.query(
        `UPDATE user_district_assignments
            SET is_active = false, valid_to = NOW()
          WHERE id = $1 AND district_id = $2 AND is_active`,
        [assignmentId, assignment.district_id],
      );
      const rows: AssignmentRow[] = await manager.query(
        `INSERT INTO user_district_assignments
           (user_id, district_id, assignment_role, supervisor_id, assigned_by)
         VALUES ($1, $2, 'SURVEYOR', $3, $4)
         RETURNING id, user_id, district_id, assignment_role, supervisor_id`,
        [assignment.user_id, assignment.district_id, supervisorId, actor.user_id],
      );
      await writeUserAdminAudit(manager, {
        actorUserId: actor.user_id,
        targetUserId: assignment.user_id,
        action: 'DISTRICT_ASSIGNMENT_LEAD_UPDATED',
        entityType: 'user_district_assignment',
        entityId: rows[0].id,
        oldData: assignment,
        newData: rows[0],
      });
      await notifyUsers(manager, [assignment.user_id], {
        type: 'ASSIGNMENT_CHANGED',
        title: 'Your district lead changed',
        entity_type: 'user_district_assignment',
        entity_id: String(rows[0].id),
      });
      return rows[0];
    });
  }

  async deactivateAssignment(actor: AssignmentActor, assignmentId: string) {
    this.validateAssignmentId(assignmentId);
    this.assertCanManage(actor, 'assignments.delete');
    return this.dataSource.transaction(async (manager) => {
      const assignment = await this.findActiveAssignment(actor, assignmentId, manager);
      if (actor.role_code !== 'ADMIN' && assignment.assignment_role !== 'SURVEYOR') {
        throw new ForbiddenException('Supervisors may remove surveyor assignments only.');
      }
      await manager.query(
        `UPDATE user_district_assignments
            SET is_active = false, valid_to = NOW()
          WHERE id = $1 AND district_id = $2 AND is_active`,
        [assignmentId, assignment.district_id],
      );
      await writeUserAdminAudit(manager, {
        actorUserId: actor.user_id,
        targetUserId: assignment.user_id,
        action: 'DISTRICT_ASSIGNMENT_DEACTIVATED',
        entityType: 'user_district_assignment',
        entityId: assignmentId,
        oldData: assignment,
        newData: { ...assignment, is_active: false },
      });
      await notifyUsers(manager, [assignment.user_id], {
        type: 'ASSIGNMENT_CHANGED',
        title: 'A district assignment was removed',
        entity_type: 'user_district_assignment',
        entity_id: assignmentId,
      });
      return { id: assignmentId, is_active: false };
    });
  }

  async getDistrictTeam(actor: AssignmentActor, districtId: number) {
    this.assertCanManage(actor, 'assignments.view');
    await this.assertDistrictAccessible(actor, districtId);
    const scope = scopeByDistricts(actor, 'assignment.district_id', 2);
    return this.dataSource.query(
      `SELECT assignment.id AS assignment_id, assignment.assignment_role,
              assignment.supervisor_id, user_account.id AS user_id,
              user_account.username, user_account.full_name, user_account.email,
              supervisor.full_name AS supervisor_name, assignment.valid_from
         FROM user_district_assignments assignment
         JOIN users user_account ON user_account.id = assignment.user_id
         LEFT JOIN users supervisor ON supervisor.id = assignment.supervisor_id
        WHERE assignment.district_id = $1
          AND assignment.is_active
          AND ${scope.where}
        ORDER BY assignment.assignment_role, user_account.full_name`,
      [districtId, ...scope.parameters],
    );
  }

  async getDistrictProgress(actor: AssignmentActor, districtId: number) {
    this.assertCanManage(actor, 'assignments.view');
    await this.assertDistrictAccessible(actor, districtId);
    const scope = scopeByDistricts(actor, 'assignment.district_id', 2);
    return this.dataSource.query(
      `SELECT assignment.user_id AS surveyor_id, user_account.full_name AS surveyor_name,
              COUNT(response.id)::int AS total,
              COUNT(response.id) FILTER (WHERE response.status = 'PENDING_CONFIRMATION')::int AS pending_confirmation,
              COUNT(response.id) FILTER (WHERE response.status = 'SUBMITTED')::int AS submitted,
              COUNT(response.id) FILTER (WHERE response.status = 'CONFIRMED')::int AS confirmed,
              COUNT(response.id) FILTER (WHERE response.status = 'REJECTED')::int AS rejected,
              MAX(COALESCE(response.synced_at, response.submitted_at, response.started_at)) AS last_activity
         FROM user_district_assignments assignment
         JOIN users user_account ON user_account.id = assignment.user_id
         LEFT JOIN survey_responses response
           ON response.surveyor_id = assignment.user_id
          AND response.district_id = assignment.district_id
        WHERE assignment.district_id = $1
          AND assignment.assignment_role = 'SURVEYOR'
          AND assignment.is_active
          AND ${scope.where}
        GROUP BY assignment.user_id, user_account.full_name
        ORDER BY user_account.full_name`,
      [districtId, ...scope.parameters],
    );
  }

  private assertCanManage(
    actor: AssignmentActor,
    requiredPermission: string,
    assignmentRole?: AssignmentRole,
  ): void {
    if (actor.role_code === 'ADMIN') return;
    if (
      actor.role_code === 'SUPERVISOR' &&
      actor.permissions?.includes(requiredPermission) &&
      (!assignmentRole || assignmentRole === 'SURVEYOR')
    ) {
      return;
    }
    throw new ForbiddenException('Only admins or district supervisors may manage assignments.');
  }

  private async assertDistrictAccessible(
    actor: AssignmentActor,
    districtId: number,
    executor: QueryExecutor = this.dataSource,
  ): Promise<void> {
    const scope = scopeByDistricts(actor, 'district.id', 2);
    const rows: Array<{ id: number }> = await executor.query(
      `SELECT district.id
         FROM districts district
        WHERE district.id = $1
          AND ${scope.where}`,
      [districtId, ...scope.parameters],
    );
    if (!rows.length) {
      throw new NotFoundException('District not found or outside your assigned districts.');
    }
  }

  private async assertUserRole(
    userId: string,
    assignmentRole: AssignmentRole,
    executor: QueryExecutor,
  ): Promise<void> {
    const rows: Array<{ role_code: string; is_active: boolean }> = await executor.query(
      `SELECT role.code AS role_code, user_account.is_active
         FROM users user_account
         JOIN roles role ON role.id = user_account.role_id
        WHERE user_account.id = $1`,
      [userId],
    );
    if (!rows[0] || !rows[0].is_active) {
      throw new NotFoundException('Active user not found.');
    }
    if (rows[0].role_code !== assignmentRole) {
      throw new BadRequestException(`Only a ${assignmentRole.toLowerCase()} account can receive this assignment.`);
    }
  }

  private async assertSupervisor(
    supervisorId: string | null,
    districtId: number,
    executor: QueryExecutor,
  ): Promise<void> {
    if (!supervisorId) return;
    const rows: Array<{ id: string }> = await executor.query(
      `SELECT supervisor.id
         FROM users supervisor
         JOIN roles role ON role.id = supervisor.role_id
         JOIN user_district_assignments assignment
           ON assignment.user_id = supervisor.id
          AND assignment.district_id = $2
          AND assignment.assignment_role = 'SUPERVISOR'
          AND assignment.is_active
        WHERE supervisor.id = $1
          AND supervisor.is_active
          AND role.code = 'SUPERVISOR'`,
      [supervisorId, districtId],
    );
    if (!rows.length) {
      throw new BadRequestException('The selected lead must be an active supervisor assigned to the same district.');
    }
  }

  private async findActiveAssignment(
    actor: AssignmentActor,
    assignmentId: string,
    executor: QueryExecutor,
  ): Promise<AssignmentRow> {
    const scope = scopeByDistricts(actor, 'assignment.district_id', 2);
    const rows: AssignmentRow[] = await executor.query(
      `SELECT assignment.id, assignment.user_id, assignment.district_id,
              assignment.assignment_role, assignment.supervisor_id
         FROM user_district_assignments assignment
        WHERE assignment.id = $1
          AND assignment.is_active
          AND ${scope.where}
        FOR UPDATE`,
      [assignmentId, ...scope.parameters],
    );
    if (!rows.length) {
      throw new NotFoundException('Active assignment not found or outside your assigned districts.');
    }
    return rows[0];
  }

  private isUniqueViolation(error: unknown): boolean {
    return Boolean(
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23505',
    );
  }

  private validateAssignmentId(assignmentId: string): void {
    if (!/^[1-9]\d*$/.test(assignmentId)) {
      throw new BadRequestException('Assignment ID must be a positive integer.');
    }
  }
}
