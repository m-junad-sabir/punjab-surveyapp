import { api } from './api';
import { deleteComplaint, getComplaintsForOwner, saveComplaint } from './db';
import type { StoredComplaint } from './db';

export const COMPLAINT_CATEGORIES = [
  { value: 'ACCESS_DENIED', label: 'Access denied' },
  { value: 'SAFETY', label: 'Safety' },
  { value: 'UNIT_CLOSED', label: 'Unit closed' },
  { value: 'HARASSMENT', label: 'Harassment' },
  { value: 'TECHNICAL', label: 'Technical' },
  { value: 'OTHER', label: 'Other' },
] as const;

export const MAX_VOICE_SECONDS = 120;
export const MAX_VIDEO_SECONDS = 30;

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3',
  'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
};

export function buildComplaintFormData(complaint: StoredComplaint): FormData {
  const formData = new FormData();
  formData.append('id', complaint.id);
  formData.append('district_id', String(complaint.district_id));
  formData.append('category', complaint.category);
  formData.append('message', complaint.message);
  formData.append('lat', String(complaint.lat));
  formData.append('lng', String(complaint.lng));
  if (complaint.accuracy_m != null) formData.append('accuracy_m', String(complaint.accuracy_m));
  formData.append('client_created_at', complaint.client_created_at);
  formData.append('durations', JSON.stringify(complaint.media.map((item) => item.duration_s)));
  complaint.media.forEach((item, index) => {
    const mime = item.blob.type.split(';')[0];
    formData.append('files', item.blob, `${index}-${item.kind.toLowerCase()}.${EXTENSIONS[mime] ?? 'bin'}`);
  });
  return formData;
}

let uploading: Promise<number> | null = null;

/** Uploads queued complaints; the client UUID makes retries idempotent. Returns the uploaded count. */
export function uploadPendingComplaints(ownerId: string): Promise<number> {
  if (uploading) return uploading;
  uploading = (async () => {
    let uploaded = 0;
    for (const complaint of await getComplaintsForOwner(ownerId)) {
      try {
        await api.complaints.upload(buildComplaintFormData(complaint));
        await deleteComplaint(complaint.id);
        uploaded += 1;
      } catch (error) {
        const status = (error as { status?: number }).status;
        if (status === undefined || status >= 500 || status === 401) {
          break; // offline or server down: keep queue order and retry later
        }
        await saveComplaint({
          ...complaint,
          status: 'failed',
          error: error instanceof Error ? error.message : 'Upload failed.',
        });
      }
    }
    return uploaded;
  })().finally(() => { uploading = null; });
  return uploading;
}
