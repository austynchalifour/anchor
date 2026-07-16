import { v4 as uuid } from "uuid";
import type { Db } from "../db/schema.js";
import type { SessionType } from "../types.js";

export type SessionRecord = {
  id: string;
  channelId: string;
  userId: string;
  sessionType: SessionType;
  parentId?: string;
  status: string;
  allowlist: string[];
  createdAt: number;
  updatedAt: number;
};

export class SessionStore {
  constructor(private db: Db) {}

  create(input: {
    channelId: string;
    userId: string;
    sessionType: SessionType;
    parentId?: string;
    allowlist: string[];
  }): SessionRecord {
    const now = Date.now();
    const id = uuid();
    this.db
      .prepare(
        `INSERT INTO sessions
         (id, channel_id, user_id, session_type, parent_id, status, allowlist_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      )
      .run(
        id,
        input.channelId,
        input.userId,
        input.sessionType,
        input.parentId ?? null,
        JSON.stringify(input.allowlist),
        now,
        now,
      );
    return this.get(id)!;
  }

  get(id: string): SessionRecord | undefined {
    const row = this.db
      .prepare(`SELECT * FROM sessions WHERE id = ?`)
      .get(id) as
      | {
          id: string;
          channel_id: string;
          user_id: string;
          session_type: SessionType;
          parent_id: string | null;
          status: string;
          allowlist_json: string;
          created_at: number;
          updated_at: number;
        }
      | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      channelId: row.channel_id,
      userId: row.user_id,
      sessionType: row.session_type,
      parentId: row.parent_id ?? undefined,
      status: row.status,
      allowlist: JSON.parse(row.allowlist_json) as string[],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  setStatus(id: string, status: string): void {
    this.db
      .prepare(`UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?`)
      .run(status, Date.now(), id);
  }

  list(limit = 100): SessionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM sessions ORDER BY created_at DESC LIMIT ?`,
      )
      .all(limit) as Array<{
      id: string;
      channel_id: string;
      user_id: string;
      session_type: SessionType;
      parent_id: string | null;
      status: string;
      allowlist_json: string;
      created_at: number;
      updated_at: number;
    }>;
    return rows.map((row) => ({
      id: row.id,
      channelId: row.channel_id,
      userId: row.user_id,
      sessionType: row.session_type,
      parentId: row.parent_id ?? undefined,
      status: row.status,
      allowlist: JSON.parse(row.allowlist_json) as string[],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  children(parentId: string): SessionRecord[] {
    return this.list(500).filter((s) => s.parentId === parentId);
  }

  findActive(channelId: string, userId: string): SessionRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM sessions
         WHERE channel_id = ? AND user_id = ? AND status = 'active' AND parent_id IS NULL
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(channelId, userId) as
      | {
          id: string;
          channel_id: string;
          user_id: string;
          session_type: SessionType;
          parent_id: string | null;
          status: string;
          allowlist_json: string;
          created_at: number;
          updated_at: number;
        }
      | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      channelId: row.channel_id,
      userId: row.user_id,
      sessionType: row.session_type,
      parentId: row.parent_id ?? undefined,
      status: row.status,
      allowlist: JSON.parse(row.allowlist_json) as string[],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  appendMessage(sessionId: string, role: string, content: string): void {
    this.db
      .prepare(
        `INSERT INTO messages (id, session_id, role, content, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(uuid(), sessionId, role, content, Date.now());
  }

  getMessages(
    sessionId: string,
  ): Array<{ role: string; content: string; created_at: number }> {
    return this.db
      .prepare(
        `SELECT role, content, created_at FROM messages
         WHERE session_id = ? ORDER BY created_at ASC`,
      )
      .all(sessionId) as Array<{
      role: string;
      content: string;
      created_at: number;
    }>;
  }
}
