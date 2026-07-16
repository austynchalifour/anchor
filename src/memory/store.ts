import { v4 as uuid } from "uuid";
import type { Db } from "../db/schema.js";
import type { MiloConfig } from "../config.js";
import type { AuditLog } from "../gateway/audit.js";

export type MemoryRecord = {
  id: string;
  userId: string;
  projectId: string | null;
  key: string;
  value: string;
  sourceSessionId: string | null;
  createdAt: number;
};

export class MemoryStore {
  constructor(
    private db: Db,
    private config: MiloConfig,
    private audit: AuditLog,
  ) {}

  write(input: {
    userId: string;
    projectId?: string;
    key: string;
    value: string;
    sourceSessionId?: string;
  }): MemoryRecord {
    const value = input.value.slice(0, this.config.memory.maxValueChars);
    const id = uuid();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO memories (id, user_id, project_id, key, value, source_session_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, project_id, key) DO UPDATE SET
           value = excluded.value,
           source_session_id = excluded.source_session_id,
           created_at = excluded.created_at`,
      )
      .run(
        id,
        input.userId,
        input.projectId ?? null,
        input.key,
        value,
        input.sourceSessionId ?? null,
        now,
      );
    this.audit.write(
      "memory.write",
      { key: input.key, userId: input.userId, projectId: input.projectId },
      input.sourceSessionId,
    );
    return this.list(input.userId, input.projectId).find((m) => m.key === input.key)!;
  }

  list(userId: string, projectId?: string): MemoryRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, user_id, project_id, key, value, source_session_id, created_at
         FROM memories WHERE user_id = ?
         AND (project_id IS ? OR ? IS NULL)
         ORDER BY created_at DESC`,
      )
      .all(userId, projectId ?? null, projectId ?? null) as Array<{
      id: string;
      user_id: string;
      project_id: string | null;
      key: string;
      value: string;
      source_session_id: string | null;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      projectId: r.project_id,
      key: r.key,
      value: r.value,
      sourceSessionId: r.source_session_id,
      createdAt: r.created_at,
    }));
  }

  query(userId: string, q: string, projectId?: string): MemoryRecord[] {
    const all = this.list(userId, projectId);
    const lower = q.toLowerCase();
    return all.filter(
      (m) =>
        m.key.toLowerCase().includes(lower) ||
        m.value.toLowerCase().includes(lower),
    );
  }

  delete(id: string, userId: string): boolean {
    const info = this.db
      .prepare(`DELETE FROM memories WHERE id = ? AND user_id = ?`)
      .run(id, userId);
    if (info.changes > 0) {
      this.audit.write("memory.delete", { id, userId });
    }
    return info.changes > 0;
  }

  formatForPrompt(userId: string, limit = 12): string {
    const items = this.list(userId).slice(0, limit);
    if (!items.length) return "(no long-term memories)";
    return items.map((m) => `- [${m.key}] ${m.value}`).join("\n");
  }
}
