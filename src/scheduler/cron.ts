import cron from "node-cron";
import { v4 as uuid } from "uuid";
import type { MiloConfig } from "../config.js";
import type { AuditLog } from "../gateway/audit.js";
import type { Db } from "../db/schema.js";
import type { InboundMessage } from "../types.js";

export type JobRunner = (msg: InboundMessage) => Promise<{
  sessionId: string;
  reply: string;
}>;

export class Scheduler {
  private tasks: cron.ScheduledTask[] = [];

  constructor(
    private config: MiloConfig,
    private db: Db,
    private audit: AuditLog,
    private runJob: JobRunner,
    private deliver: (channelId: string, userId: string, text: string, sessionId: string) => void,
  ) {}

  start(): void {
    if (!this.config.scheduler.enabled) return;
    for (const job of this.config.scheduler.jobs) {
      if (!job.enabled) continue;
      if (!cron.validate(job.cron)) {
        this.audit.write("scheduler.invalid_cron", { jobId: job.id, cron: job.cron });
        continue;
      }
      const task = cron.schedule(
        job.cron,
        () => {
          void this.execute(job.id, job.prompt, job.channel);
        },
        { timezone: this.config.scheduler.timezone },
      );
      this.tasks.push(task);
      this.audit.write("scheduler.registered", { jobId: job.id, cron: job.cron });
    }
  }

  stop(): void {
    for (const t of this.tasks) t.stop();
    this.tasks = [];
  }

  async execute(
    jobId: string,
    prompt: string,
    channel: string,
  ): Promise<void> {
    const runId = uuid();
    try {
      const result = await this.runJob({
        channelId: channel,
        userId: "scheduler",
        text: prompt,
        timestamp: Date.now(),
        raw: { jobId, scheduled: true },
      });
      this.db
        .prepare(
          `INSERT INTO jobs_run (id, job_id, session_id, status, result, created_at)
           VALUES (?, ?, ?, 'ok', ?, ?)`,
        )
        .run(runId, jobId, result.sessionId, result.reply, Date.now());
      this.deliver(channel, "scheduler", result.reply, result.sessionId);
      this.audit.write("scheduler.job_ok", { jobId, sessionId: result.sessionId });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.db
        .prepare(
          `INSERT INTO jobs_run (id, job_id, session_id, status, result, created_at)
           VALUES (?, ?, NULL, 'error', ?, ?)`,
        )
        .run(runId, jobId, message, Date.now());
      this.audit.write("scheduler.job_error", { jobId, message });
    }
  }
}
