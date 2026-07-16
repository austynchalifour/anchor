# TOOLS.md — Tool & permission policy

This file is narrative policy. Enforcement is in code (`permissions` + session allowlists).

## Categories
| Category | Risk | Default |
|----------|------|---------|
| filesystem | medium | read for primary; none for guests |
| network | high | deny unless skill + session allow |
| shell | critical | primary allowlist only |
| browser | critical | off unless tools.browser.enabled |
| credentials | critical | never for sub-agents / scheduled |
| payments | critical | feature-flagged + confirmation |

## Session types
- **primary** — interactive user session on a trusted local channel; may use allowlisted high-risk tools.
- **subagent** — subset of parent tools; high-risk denied by default.
- **scheduled** — cron jobs; no shell/browser/credentials/payments.
- **channel_guest** — external channel without explicit trust elevation; tools minimized.

## Skills
Skills must declare permissions in `SKILL.md` frontmatter. Runtime intersects declaration ∩ session allowlist ∩ global deny list. Missing declaration ⇒ deny.
