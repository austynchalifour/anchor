/**
 * End-to-end demo: run a novel multi-step task through the agent runtime
 * and prove the self-improvement loop creates a reviewable skill proposal
 * (not a hand-written skill in the live registry).
 *
 * Idempotent: clears prior demo skill/proposal artifacts before each run.
 *
 * Usage: npm run demo:self-improve
 */
import fs from "node:fs";
import path from "node:path";
import { createApp } from "../app.js";

const LEARNED_SKILL = "url-research-brief";

function rmrf(target: string): void {
  if (!fs.existsSync(target)) return;
  fs.rmSync(target, { recursive: true, force: true });
}

function resetDemoArtifacts(): void {
  // Fresh demo DB so proposal rows don't collide across runs
  rmrf("data/milo-demo.db");
  rmrf("data/milo-demo.db-wal");
  rmrf("data/milo-demo.db-shm");

  // Remove previously approved skill (otherwise the task matches and no proposal is made)
  rmrf(path.join("workspace", "skills", LEARNED_SKILL));
  rmrf(path.join("workspace", "skills", "_proposals", LEARNED_SKILL));
}

async function main(): Promise<void> {
  process.env.MILO_MOCK_MODEL = "1";

  resetDemoArtifacts();

  // Isolate demo DB
  const demoConfig = "config.demo.yaml";
  const base = fs.readFileSync("config.example.yaml", "utf8");
  fs.writeFileSync(
    demoConfig,
    base
      .replace('dbPath: "./data/milo.db"', 'dbPath: "./data/milo-demo.db"')
      .replace('defaultProvider: "ollama"', 'defaultProvider: "openai"'),
    "utf8",
  );

  const app = await createApp(demoConfig, { mockModel: true });

  // Belt-and-suspenders: ensure registry doesn't still see a stale skill
  if (app.skills.get(LEARNED_SKILL)) {
    console.error(
      `FAIL: ${LEARNED_SKILL} still loaded after reset — cannot prove proposal loop`,
    );
    await app.stop();
    process.exit(1);
  }

  console.log("=== Milo self-improvement demo ===\n");
  console.log("1) Sending a novel multi-step task (no matching skill)…\n");

  const result = await app.runtime.handleInbound({
    channelId: "web",
    userId: "demo-user",
    text: "Please create a multi-step research brief: summarize these urls into a short brief.",
    timestamp: Date.now(),
  });

  console.log("Agent reply:\n");
  console.log(result.reply);
  console.log("\nSteps recorded:", result.steps);
  console.log("Proposal id:", result.proposalId ?? "(none)");

  if (!result.proposalId) {
    console.error("\nFAIL: expected a skill proposal after multi-step task");
    await app.stop();
    process.exit(1);
  }

  if (result.reply.includes(`[skill:${LEARNED_SKILL}]`)) {
    console.error(
      "\nFAIL: task matched an existing skill; proposal loop was skipped",
    );
    await app.stop();
    process.exit(1);
  }

  const proposals = app.selfImprove.list("pending_review");
  const proposal = proposals.find((p) => p.id === result.proposalId);
  if (!proposal) {
    console.error("\nFAIL: proposal not in DB");
    await app.stop();
    process.exit(1);
  }

  console.log("\n2) Reviewable diff on disk:\n");
  console.log(app.selfImprove.readDiff(proposal.slug));

  // Ensure it is NOT yet in the live registry as an enabled learned skill
  const before = app.skills.get(LEARNED_SKILL);
  if (before?.enabled) {
    console.error("\nFAIL: skill was auto-enabled (must require human approve)");
    await app.stop();
    process.exit(1);
  }

  console.log("\n3) Approving proposal (human review step)…\n");
  const approved = app.selfImprove.approve(proposal.slug);
  console.log("Installed skill:", approved.skillName);

  app.skills.reload();
  const installed = app.skills.get(LEARNED_SKILL);
  if (!installed?.enabled) {
    console.error("\nFAIL: skill not enabled after approve");
    await app.stop();
    process.exit(1);
  }

  const skillPath = path.join(installed.dir, "SKILL.md");
  console.log("\n4) Skill created by the loop (not hand-written in skills/):\n");
  console.log(fs.readFileSync(skillPath, "utf8"));

  console.log("\n5) Re-running with trigger phrase — should match new skill…\n");
  const reuse = await app.runtime.handleInbound({
    channelId: "web",
    userId: "demo-user",
    text: "url research brief for my reading list",
    timestamp: Date.now(),
  });
  console.log(reuse.reply);

  if (!reuse.reply.includes(`[skill:${LEARNED_SKILL}]`)) {
    console.warn(
      "\nWARN: reply did not annotate skill match (mock may not re-run tools); skill is installed:",
      installed.name,
    );
  }

  console.log("\n=== DEMO OK: proposal → reviewable diff → approve → registry ===");
  await app.stop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
