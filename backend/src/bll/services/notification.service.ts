import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Observable } from 'rxjs';

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: string | null;
  created_at: string;
  read_at: string | null;
}

const NOTIFICATION_COLUMNS = 'id::text AS id, type, title, body, entity_type, entity_id, created_at, read_at';
const STREAM_POLL_MS = 10_000;
const STREAM_HEARTBEAT_MS = 25_000;

@Injectable()
export class NotificationService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(userId: string, unreadOnly: boolean) {
    const items: NotificationRow[] = await this.dataSource.query(
      `SELECT ${NOTIFICATION_COLUMNS}
         FROM notifications
        WHERE user_id = $1 AND ($2::boolean = false OR read_at IS NULL)
        ORDER BY created_at DESC, id DESC
        LIMIT 50`,
      [userId, unreadOnly],
    );
    return { items, unread_count: await this.unreadCount(userId) };
  }

  async unreadCount(userId: string): Promise<number> {
    const rows: Array<{ count: number }> = await this.dataSource.query(
      'SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL',
      [userId],
    );
    return rows[0]?.count ?? 0;
  }

  async markRead(userId: string, id: string) {
    if (!/^[1-9]\d*$/.test(id)) throw new NotFoundException('Notification not found.');
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `UPDATE notifications SET read_at = COALESCE(read_at, now())
        WHERE id = $1 AND user_id = $2
        RETURNING id::text AS id`,
      [id, userId],
    );
    if (!rows.length) throw new NotFoundException('Notification not found.');
    return { id, unread_count: await this.unreadCount(userId) };
  }

  async markAllRead(userId: string) {
    await this.dataSource.query(
      'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
      [userId],
    );
    return { unread_count: 0 };
  }

  /**
   * SSE stream backed by short DB polling, so it works across restarts and
   * transactions without an in-process event bus (single Render instance).
   */
  stream(userId: string, lastEventId?: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      let lastId = /^\d+$/.test(lastEventId ?? '') ? lastEventId! : null;
      let closed = false;

      const poll = async () => {
        try {
          if (lastId === null) {
            const rows: Array<{ max: string | null }> = await this.dataSource.query(
              'SELECT MAX(id)::text AS max FROM notifications WHERE user_id = $1',
              [userId],
            );
            lastId = rows[0]?.max ?? '0';
            subscriber.next({ type: 'unread', data: { unread_count: await this.unreadCount(userId) } } as MessageEvent);
            return;
          }
          const rows: NotificationRow[] = await this.dataSource.query(
            `SELECT ${NOTIFICATION_COLUMNS}
               FROM notifications
              WHERE user_id = $1 AND id > $2
              ORDER BY id
              LIMIT 50`,
            [userId, lastId],
          );
          if (closed || !rows.length) return;
          for (const row of rows) {
            subscriber.next({ id: row.id, type: 'notification', data: row } as unknown as MessageEvent);
            lastId = row.id;
          }
          subscriber.next({ type: 'unread', data: { unread_count: await this.unreadCount(userId) } } as MessageEvent);
        } catch {
          // Keep the stream open; the next poll retries.
        }
      };

      void poll();
      const pollTimer = setInterval(() => void poll(), STREAM_POLL_MS);
      const heartbeat = setInterval(
        () => subscriber.next({ type: 'ping', data: {} } as MessageEvent),
        STREAM_HEARTBEAT_MS,
      );
      return () => {
        closed = true;
        clearInterval(pollTimer);
        clearInterval(heartbeat);
      };
    });
  }
}
