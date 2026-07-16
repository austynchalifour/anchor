---
name: url-research-brief
description: "Build a short research brief from multiple URL titles"
triggers:
  - "research brief"
  - "summarize these urls"
  - "url research brief"
permissions:
  filesystem: none
  network: none
  shell: none
  browser: none
  credentials: none
  payments: none
enabled: false
---

# Build a short research brief from multiple URL titles

This skill was distilled by Milo's self-improvement loop from a completed multi-step task.
It is instruction-only unless additional executables are added after review.

## Steps
1. fetch_title https://example.com → Example Domain
2. fetch_title https://example.org → Example Organization
3. compose_brief (2 titles)

## Guardrails
- Instruction-only reuse of the distilled steps
- Do not escalate to shell/browser/credentials
- Network fetch tools remain unavailable unless a future revision declares network:use and is re-reviewed

