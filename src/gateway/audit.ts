import { v4 as uuid } from "uuid";
import type { Db } from "../db/schema.js";

export class AuditLog {
  constructor(
    private db: Db,
    private enabled: boolean,
  ) {}

  write(
    kind: string,
    detail: Record<string, unknown>,
    sessionId?: string,
  ): void {
    if (!this.enabled) return;
    this.db
      .prepare(
        `INSERT INTO audit_log (id, session_id, kind, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(uuid(), sessionId ?? null, kind, JSON.stringify(detail), Date.now());
  }

  recent(limit = 50): Array<{
    id: string;
    session_id: string | null;
    kind: string;
    detail_json: string;
    created_at: number;
  }> {
    return this.db
      .prepare(
        `SELECT id, session_id, kind, detail_json, created_at
         FROM audit_log ORDER BY created_at DESC LIMIT ?`,
      )
      .all(limit) as Array<{
      id: string;
      session_id: string | null;
      kind: string;
      detail_json: string;
      created_at: number;
    }>;
  }
}
