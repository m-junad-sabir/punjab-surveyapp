import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { PhotoStorageService } from './photo-storage.service';
import { DistrictScopeUser, scopeByDistricts } from '../../common/utils/district-scope';
import { districtLeadIds, notifyUsers } from '../../common/utils/notifications';

export const COMPLAINT_CATEGORIES = [
  'ACCESS_DENIED', 'SAFETY', 'UNIT_CLOSED', 'HARASSMENT', 'TECHNICAL', 'OTHER',
] as const;
export const COMPLAINT_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;

export const MAX_COMPLAINT_FILES = 8;
export const MAX_COMPLAINT_FILE_BYTES = 40 * 1024 * 1024;

const MEDIA_RULES: Record<'PHOTO' | 'AUDIO' | 'VIDEO', { mimes: string[]; maxBytes: number }> = {
  PHOTO: { mimes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 5 * 1024 * 1024 },
  AUDIO: {
    mimes: ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/x-m4a', 'audio/wav'],
    maxBytes: 10 * 1024 * 1024,
  },
  VIDEO: { mimes: ['video/webm', 'video/mp4', 'video/quicktime'], maxBytes: MAX_COMPLAINT_FILE_BYTES },
};

export interface ComplaintActor extends DistrictScopeUser {
  permissions?: string[];
}

export interface CreateComplaintInput {
  id: string;
  district_id: number;
  category: string;
  message: string;
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  client_created_at?: string | null;
  durations?: Array<number | null>;
}

export interface UploadedMedia {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

const COMPLAINT_COLUMNS = `
  complaint.id, complaint.complaint_code, complaint.reporter_id,
  reporter.full_name AS reporter_name,
  complaint.district_id, district.name AS district_name,
  complaint.category, complaint.message, complaint.lat, complaint.lng, complaint.accuracy_m,
  complaint.status, complaint.assigned_to, complaint.created_at,
  complaint.client_created_at, complaint.resolved_at,
  (SELECT COUNT(*)::int FROM complaint_attachments attachment
    WHERE attachment.complaint_id = complaint.id) AS attachment_count`;

const COMPLAINT_FROM = `
  FROM complaints complaint
  JOIN users reporter ON reporter.id = complaint.reporter_id
  JOIN districts district ON district.id = complaint.district_id`;

export function mediaKind(mime: string): 'PHOTO' | 'AUDIO' | 'VIDEO' | null {
  const base = mime.split(';')[0].trim().toLowerCase();
  for (const [kind, rule] of Object.entries(MEDIA_RULES)) {
    if (rule.mimes.includes(base)) return kind as 'PHOTO' | 'AUDIO' | 'VIDEO';
  }
  return null;
}

@Injectable()
export class ComplaintService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: PhotoStorageService,
  ) {}

  async create(actor: ComplaintActor, input: CreateComplaintInput, files: UploadedMedia[] = []) {
    this.validateInput(input);
    if (files.length > MAX_COMPLAINT_FILES) {
      throw new BadRequestException(`At most ${MAX_COMPLAINT_FILES} attachments are allowed.`);
    }
    const media = files.map((file, index) => {
      const kind = mediaKind(file.mimetype);
      if (!kind) throw new BadRequestException(`Unsupported attachment type: ${file.mimetype}`);
      if (file.size > MEDIA_RULES[kind].maxBytes) {
        throw new BadRequestException(`${kind.toLowerCase()} attachment is too large.`);
      }
      const duration = input.durations?.[index];
      return {
        ...file,
        kind,
        mime: file.mimetype.split(';')[0].trim().toLowerCase(),
        duration: typeof duration === 'number' && Number.isFinite(duration) ? duration : null,
      };
    });

    const existing = await this.dataSource.query(
      'SELECT reporter_id FROM complaints WHERE id = $1',
      [input.id],
    );
    if (existing.length) {
      if (existing[0].reporter_id !== actor.user_id) {
        throw new ForbiddenException('This complaint belongs to another user.');
      }
      return this.findOne(actor, input.id);
    }

    const district = await this.dataSource.query('SELECT id FROM districts WHERE id = $1', [input.district_id]);
    if (!district.length) throw new BadRequestException('Unknown district.');

    const stored: string[] = [];
    try {
      const attachments = [];
      for (const file of media) {
        const key = `complaints/${input.id}/${randomUUID()}`;
        await this.storage.save(key, file.buffer, file.mime);
        stored.push(key);
        attachments.push({ key, file });
      }

      await this.dataSource.transaction(async (manager) => {
        await manager.query(
          `INSERT INTO complaints
             (id, reporter_id, district_id, category, message, lat, lng, accuracy_m,
              location, client_created_at)
           VALUES ($1, $2, $3, $4, $5, $6::float8, $7::float8, $8,
                   ST_SetSRID(ST_MakePoint($7::float8, $6::float8), 4326), $9)`,
          [
            input.id, actor.user_id, input.district_id, input.category, input.message.trim(),
            input.lat, input.lng, input.accuracy_m ?? null, input.client_created_at ?? null,
          ],
        );
        for (const { key, file } of attachments) {
          await manager.query(
            `INSERT INTO complaint_attachments
               (complaint_id, kind, storage_key, mime, size_bytes, duration_s)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [input.id, file.kind, key, file.mime, file.size, file.duration],
          );
        }
        const [{ complaint_code }] = await manager.query(
          'SELECT complaint_code FROM complaints WHERE id = $1',
          [input.id],
        );
        const leads = (await districtLeadIds(manager, input.district_id))
          .filter((id) => id !== actor.user_id);
        await notifyUsers(manager, leads, {
          type: 'COMPLAINT_CREATED',
          title: `New complaint ${complaint_code}: ${input.category.replace('_', ' ').toLowerCase()}`,
          body: input.message.trim().slice(0, 200),
          entity_type: 'complaint',
          entity_id: input.id,
        });
      });
    } catch (error) {
      await Promise.all(stored.map((key) => this.storage.remove(key).catch(() => undefined)));
      throw error;
    }
    return this.findOne(actor, input.id);
  }

  async listDistricts(): Promise<Array<{ id: number; name: string }>> {
    return this.dataSource.query('SELECT id, name FROM districts ORDER BY name');
  }

  async listMine(actor: ComplaintActor) {
    return this.dataSource.query(
      `SELECT ${COMPLAINT_COLUMNS} ${COMPLAINT_FROM}
        WHERE complaint.reporter_id = $1
        ORDER BY complaint.created_at DESC
        LIMIT 100`,
      [actor.user_id],
    );
  }

  async list(actor: ComplaintActor, rawStatus?: string, rawDistrict?: string) {
    const status = rawStatus?.trim().toUpperCase();
    if (status && !COMPLAINT_STATUSES.includes(status as typeof COMPLAINT_STATUSES[number])) {
      throw new BadRequestException('Unsupported complaint status.');
    }
    const districtId = rawDistrict ? Number(rawDistrict) : null;
    if (rawDistrict && !Number.isInteger(districtId)) {
      throw new BadRequestException('district_id must be an integer.');
    }
    const scope = scopeByDistricts(actor, 'complaint.district_id', 3);
    return this.dataSource.query(
      `SELECT ${COMPLAINT_COLUMNS} ${COMPLAINT_FROM}
        WHERE ($1::varchar IS NULL OR complaint.status = $1)
          AND ($2::int IS NULL OR complaint.district_id = $2)
          AND ${scope.where}
        ORDER BY complaint.created_at DESC
        LIMIT 200`,
      [status ?? null, districtId, ...scope.parameters],
    );
  }

  async findOne(actor: ComplaintActor, id: string) {
    const complaint = await this.loadAccessible(actor, id);
    const [attachments, comments] = await Promise.all([
      this.dataSource.query(
        `SELECT id, kind, mime, size_bytes, duration_s, created_at
           FROM complaint_attachments WHERE complaint_id = $1 ORDER BY created_at`,
        [id],
      ),
      this.dataSource.query(
        `SELECT comment.id::text AS id, comment.body, comment.created_at,
                comment.author_id, author.full_name AS author_name
           FROM complaint_comments comment
           JOIN users author ON author.id = comment.author_id
          WHERE comment.complaint_id = $1
          ORDER BY comment.created_at`,
        [id],
      ),
    ]);
    return { ...complaint, attachments, comments };
  }

  async update(actor: ComplaintActor, id: string, input: { status?: string; assigned_to?: string | null }) {
    const complaint = await this.loadAccessible(actor, id, true);
    if (input.status && !COMPLAINT_STATUSES.includes(input.status as typeof COMPLAINT_STATUSES[number])) {
      throw new BadRequestException('Unsupported complaint status.');
    }
    await this.dataSource.query(
      `UPDATE complaints
          SET status = COALESCE($2, status),
              assigned_to = CASE WHEN $3::boolean THEN $4::uuid ELSE assigned_to END,
              resolved_at = CASE
                WHEN COALESCE($2, status) IN ('RESOLVED', 'CLOSED') THEN COALESCE(resolved_at, now())
                ELSE NULL END
        WHERE id = $1`,
      [
        id,
        input.status ?? null,
        Object.prototype.hasOwnProperty.call(input, 'assigned_to'),
        input.assigned_to ?? null,
      ],
    );
    if (input.status && input.status !== complaint.status) {
      await notifyUsers(this.dataSource, [complaint.reporter_id, input.assigned_to], {
        type: 'COMPLAINT_UPDATED',
        title: `Complaint ${complaint.complaint_code} is now ${input.status.replace('_', ' ').toLowerCase()}`,
        entity_type: 'complaint',
        entity_id: id,
      });
    }
    return this.findOne(actor, id);
  }

  async addComment(actor: ComplaintActor, id: string, body: string) {
    const text = typeof body === 'string' ? body.trim() : '';
    if (!text || text.length > 2000) {
      throw new BadRequestException('Comment must be 1–2000 characters.');
    }
    const complaint = await this.loadAccessible(actor, id);
    if (complaint.reporter_id !== actor.user_id && !this.canManage(actor)) {
      throw new ForbiddenException('You cannot comment on this complaint.');
    }
    await this.dataSource.query(
      'INSERT INTO complaint_comments (complaint_id, author_id, body) VALUES ($1, $2, $3)',
      [id, actor.user_id, text],
    );
    const recipients = complaint.reporter_id === actor.user_id
      ? [complaint.assigned_to, ...(complaint.assigned_to ? [] : await districtLeadIds(this.dataSource, complaint.district_id))]
      : [complaint.reporter_id];
    await notifyUsers(this.dataSource, recipients.filter((userId) => userId !== actor.user_id), {
      type: 'COMPLAINT_UPDATED',
      title: `New comment on complaint ${complaint.complaint_code}`,
      body: text.slice(0, 200),
      entity_type: 'complaint',
      entity_id: id,
    });
    return this.findOne(actor, id);
  }

  async getAttachment(actor: ComplaintActor, attachmentId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(attachmentId)) throw new NotFoundException('Attachment not found.');
    const rows: Array<{ complaint_id: string; storage_key: string; mime: string }> = await this.dataSource.query(
      'SELECT complaint_id, storage_key, mime FROM complaint_attachments WHERE id = $1',
      [attachmentId],
    );
    if (!rows.length) throw new NotFoundException('Attachment not found.');
    await this.loadAccessible(actor, rows[0].complaint_id);
    const file = await this.storage.read(rows[0].storage_key);
    return { data: file.data, contentType: rows[0].mime };
  }

  private canManage(actor: ComplaintActor): boolean {
    return actor.permissions?.includes('complaints.manage') ?? false;
  }

  private async loadAccessible(actor: ComplaintActor, id: string, requireManage = false) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException('Complaint not found.');
    const scope = scopeByDistricts(actor, 'complaint.district_id', 3);
    const canView = actor.permissions?.includes('complaints.view') ?? false;
    const rows = await this.dataSource.query(
      `SELECT ${COMPLAINT_COLUMNS} ${COMPLAINT_FROM}
        WHERE complaint.id = $1
          AND (complaint.reporter_id = $2 OR (${canView ? scope.where : 'FALSE'}))`,
      [id, actor.user_id, ...scope.parameters],
    );
    const complaint = rows[0];
    if (!complaint) throw new NotFoundException('Complaint not found.');
    if (requireManage && !(this.canManage(actor) && canView)) {
      throw new ForbiddenException('You cannot change this complaint.');
    }
    if (requireManage && complaint.reporter_id === actor.user_id && actor.role_code === 'SURVEYOR') {
      throw new ForbiddenException('You cannot change this complaint.');
    }
    return complaint;
  }

  private validateInput(input: CreateComplaintInput) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id ?? '')) {
      throw new BadRequestException('id must be a client-generated UUID.');
    }
    if (!Number.isInteger(input.district_id) || input.district_id < 1) {
      throw new BadRequestException('district_id is required.');
    }
    if (!COMPLAINT_CATEGORIES.includes(input.category as typeof COMPLAINT_CATEGORIES[number])) {
      throw new BadRequestException('Unsupported complaint category.');
    }
    const message = typeof input.message === 'string' ? input.message.trim() : '';
    if (!message || message.length > 4000) {
      throw new BadRequestException('Message must be 1–4000 characters.');
    }
    if (!Number.isFinite(input.lat) || input.lat < -90 || input.lat > 90 ||
        !Number.isFinite(input.lng) || input.lng < -180 || input.lng > 180) {
      throw new BadRequestException('A valid GPS location is required.');
    }
    if (input.accuracy_m != null && (!Number.isFinite(input.accuracy_m) || input.accuracy_m < 0)) {
      throw new BadRequestException('accuracy_m must be a positive number.');
    }
  }
}
