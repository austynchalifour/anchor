#!/usr/bin/env node
import { Command } from "commander";
import { createApp, startApp } from "./app.js";

const program = new Command();
program
  .name("milo")
  .description(
    "Milo — unified agentic platform (gateway + skills + self-improve)",
  )
  .version("0.1.0");

program
  .command("start")
  .description("Start the Milo gateway")
  .option("-c, --config <path>", "Config file", "config.yaml")
  .option("--mock-model", "Use deterministic mock model provider", false)
  .action(async (opts: { config: string; mockModel: boolean }) => {
    if (opts.mockModel) process.env.MILO_MOCK_MODEL = "1";
    const app = await startApp(opts.config, { mockModel: opts.mockModel });
    const shutdown = async () => {
      console.log("\nShutting down…");
      await app.stop();
      process.exit(0);
    };
    process.on("SIGINT", () => void shutdown());
    process.on("SIGTERM", () => void shutdown());
  });

const skill = program.command("skill").description("Skill registry & proposals");

skill
  .command("list")
  .description("List installed skills and pending proposals")
  .option("-c, --config <path>", "Config file", "config.yaml")
  .action(async (opts: { config: string }) => {
    const app = await createApp(opts.config, { mockModel: true });
    console.log("Installed skills:");
    for (const s of app.skills.list()) {
      console.log(
        `  - ${s.name} [${s.enabled ? "enabled" : "disabled"}] perms=${JSON.stringify(s.permissions)}`,
      );
    }
    console.log("\nProposals:");
    for (const p of app.selfImprove.list()) {
      console.log(`  - ${p.slug} (${p.status}) ${p.diffPath}`);
    }
    await app.stop();
  });

skill
  .command("approve")
  .description("Approve a pending skill proposal (installs + enables)")
  .argument("<idOrSlug>", "Proposal id or slug")
  .option("-c, --config <path>", "Config file", "config.yaml")
  .action(async (idOrSlug: string, opts: { config: string }) => {
    const app = await createApp(opts.config, { mockModel: true });
    const result = app.selfImprove.approve(idOrSlug);
    console.log(`Approved and enabled skill: ${result.skillName}`);
    console.log(`Diff was at: ${result.proposal.diffPath}`);
    await app.stop();
  });

skill
  .command("reject")
  .description("Reject a pending skill proposal")
  .argument("<idOrSlug>", "Proposal id or slug")
  .option("-c, --config <path>", "Config file", "config.yaml")
  .action(async (idOrSlug: string, opts: { config: string }) => {
    const app = await createApp(opts.config, { mockModel: true });
    app.selfImprove.reject(idOrSlug);
    console.log(`Rejected proposal: ${idOrSlug}`);
    await app.stop();
  });

skill
  .command("diff")
  .description("Print the reviewable diff for a proposal")
  .argument("<idOrSlug>", "Proposal id or slug")
  .option("-c, --config <path>", "Config file", "config.yaml")
  .action(async (idOrSlug: string, opts: { config: string }) => {
    const app = await createApp(opts.config, { mockModel: true });
    console.log(app.selfImprove.readDiff(idOrSlug));
    await app.stop();
  });

program
  .command("memory")
  .description("Inspect or delete long-term memories")
  .option("-c, --config <path>", "Config file", "config.yaml")
  .option("--user <id>", "User id", "local")
  .option("--delete <id>", "Delete memory by id")
  .action(async (opts: { config: string; user: string; delete?: string }) => {
    const app = await createApp(opts.config, { mockModel: true });
    if (opts.delete) {
      const ok = app.memory.delete(opts.delete, opts.user);
      console.log(ok ? `Deleted ${opts.delete}` : "Not found");
    } else {
      for (const m of app.memory.list(opts.user)) {
        console.log(`${m.id} [${m.key}] ${m.value}`);
      }
    }
    await app.stop();
  });

program
  .command("audit")
  .description("Show recent audit log entries")
  .option("-c, --config <path>", "Config file", "config.yaml")
  .option("-n, --limit <n>", "Limit", "30")
  .action(async (opts: { config: string; limit: string }) => {
    const app = await createApp(opts.config, { mockModel: true });
    for (const e of app.audit.recent(Number(opts.limit))) {
      console.log(
        `${new Date(e.created_at).toISOString()} ${e.kind} ${e.detail_json}`,
      );
    }
    await app.stop();
  });

await program.parseAsync(process.argv);
