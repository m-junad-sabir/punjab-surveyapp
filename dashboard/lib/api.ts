export interface DashboardUser {
  user_id: string;
  username: string;
  full_name: string;
  role_code: string;
  role_name: string;
  permissions: string[];
  must_change_password?: boolean;
}

export interface PermissionDefinition {
  code: string;
  description: string;
}

export interface RolePermissionRow {
  id: number;
  code: string;
  name: string;
  permission_codes: string[];
}

export interface RolePermissionMatrix {
  permissions: PermissionDefinition[];
  roles: RolePermissionRow[];
}

export interface UserPermissionOverrides {
  user: {
    id: string;
    username: string;
    full_name: string;
    role_code: string;
  };
  overrides: Array<{ code: string; effect: 'ALLOW' | 'DENY' }>;
  effective_permission_codes: string[];
}

export interface DashboardAccount {
  user_id: string;
  username: string;
  full_name: string;
  role_name: string;
  is_active: boolean;
}

export class DashboardApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'DashboardApiError';
  }
}

const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3002'
).replace(/\/+$/, '');

async function request<T>(
  path: string,
  token?: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await response.text();
  let payload: { message?: string } | T | null = null;
  if (text) {
    try {
      payload = JSON.parse(text) as { message?: string } | T;
    } catch {
      if (response.ok) throw new Error('The API returned an invalid JSON response.');
    }
  }
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'message' in payload
      ? String(payload.message)
      : `Dashboard API request failed (HTTP ${response.status}).`;
    throw new DashboardApiError(message, response.status);
  }
  if (payload === null) throw new Error('The API returned an empty response.');
  return payload as T;
}

export interface DashboardNotification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
}

export type ComplaintStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

export interface ComplaintRow {
  id: string;
  complaint_code: string;
  category: string;
  message: string;
  status: ComplaintStatus;
  reporter_name: string | null;
  district_name: string | null;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  created_at: string;
  attachment_count: number;
}

export interface ComplaintDetail extends ComplaintRow {
  attachments: Array<{ id: string; kind: 'PHOTO' | 'AUDIO' | 'VIDEO'; mime: string; duration_s: number | null }>;
  comments: Array<{ id: string; body: string; created_at: string; author_name: string | null }>;
}

export const notificationStreamUrl = (token: string) =>
  `${API_BASE}/notifications/stream?access_token=${encodeURIComponent(token)}`;
export const dashboardStreamUrl = (token: string) =>
  `${API_BASE}/dashboard/stream?access_token=${encodeURIComponent(token)}`;

export type SurveyStatus = 'DRAFT' | 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'RETURNED' | 'REJECTED';

export interface DistrictStats {
  district_id: number;
  district_name: string;
  division_id: number;
  division_name: string;
  registered_units: number;
  confirmed: number;
  pending_review: number;
  in_progress: number;
  rejected: number;
  surveyors: number;
  active_surveyors: number;
}

export interface DashboardSummary {
  generated_at: string;
  survey_period: { start: string; end: string };
  districts: DistrictStats[];
  enumerators: { assigned: number; active: number; unassigned: number };
  monthly: Array<{ month: string; confirmed: number }>;
  operation_status: Partial<Record<string, number>>;
}

export interface SurveyRecord {
  id: string;
  response_code: string | null;
  unit_id: string;
  unit_code: string | null;
  unit_name: string;
  division_name: string | null;
  district_name: string | null;
  tehsil_name: string | null;
  surveyor_name: string | null;
  status: SurveyStatus;
  revision: number;
  rejection_reason: string | null;
  submitted_at: string | null;
  confirmed_at: string | null;
  last_activity_at: string | null;
  operation_status: string | null;
}

export interface SurveyQuery {
  division_id?: number | null;
  status?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

function queryString(params: Record<string, string | number | null | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function fetchAttachmentUrl(token: string, id: string): Promise<string> {
  const response = await fetch(`${API_BASE}/complaints/attachments/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new DashboardApiError('Unable to load attachment.', response.status);
  return URL.createObjectURL(await response.blob());
}

export const dashboardApi = {
  summary: (token: string, divisionId: number | null) =>
    request<DashboardSummary>(`/dashboard/summary${queryString({ division_id: divisionId })}`, token),
  surveys: (token: string, query: SurveyQuery) =>
    request<{ items: SurveyRecord[]; total: number; page: number; limit: number }>(
      `/dashboard/surveys${queryString({ ...query })}`, token),
  exportSurveys: (token: string, query: SurveyQuery) =>
    request<{ items: SurveyRecord[]; truncated: boolean }>(
      `/dashboard/surveys/export${queryString({ ...query, page: undefined, limit: undefined })}`, token),
  approveUnit: (token: string, unitId: string, responseId: string) =>
    request<unknown>(`/industrial-units/${encodeURIComponent(unitId)}/approve`, token, 'POST', { response_id: responseId }),
  rejectUnit: (token: string, unitId: string, responseId: string, remarks: string) =>
    request<unknown>(`/industrial-units/${encodeURIComponent(unitId)}/reject`, token, 'POST', { response_id: responseId, remarks }),
  notifications: (token: string) =>
    request<{ items: DashboardNotification[]; unread_count: number }>('/notifications', token),
  markNotificationRead: (token: string, id: string) =>
    request<unknown>(`/notifications/${encodeURIComponent(id)}/read`, token, 'POST', {}),
  markAllNotificationsRead: (token: string) =>
    request<unknown>('/notifications/read-all', token, 'POST', {}),
  complaints: (token: string, status = '') =>
    request<ComplaintRow[]>(`/complaints${status ? `?status=${encodeURIComponent(status)}` : ''}`, token),
  complaint: (token: string, id: string) =>
    request<ComplaintDetail>(`/complaints/${encodeURIComponent(id)}`, token),
  updateComplaint: (token: string, id: string, status: ComplaintStatus) =>
    request<unknown>(`/complaints/${encodeURIComponent(id)}`, token, 'PATCH', { status }),
  commentComplaint: (token: string, id: string, body: string) =>
    request<unknown>(`/complaints/${encodeURIComponent(id)}/comments`, token, 'POST', { body }),
  login: (username: string, password: string) =>
    request<{ access_token: string; user: DashboardUser }>(
      '/auth/login',
      undefined,
      'POST',
      { username, password },
    ),
  me: (token: string) => request<DashboardUser>('/auth/me', token),
  users: (token: string) => request<DashboardAccount[]>('/auth/users', token),
  roleMatrix: (token: string) =>
    request<RolePermissionMatrix>('/admin/roles/permissions', token),
  saveRoleMatrix: (token: string, roles: Array<{ role_id: number; permission_codes: string[] }>) =>
    request<RolePermissionMatrix>(
      '/admin/roles/permissions',
      token,
      'PUT',
      { roles },
    ),
  userOverrides: (token: string, userId: string) =>
    request<UserPermissionOverrides>(`/admin/users/${encodeURIComponent(userId)}/permissions`, token),
  saveUserOverrides: (
    token: string,
    userId: string,
    overrides: Array<{ code: string; effect: 'ALLOW' | 'DENY' }>,
  ) => request<UserPermissionOverrides>(
    `/admin/users/${encodeURIComponent(userId)}/permissions`,
    token,
    'PUT',
    { overrides },
  ),
};
