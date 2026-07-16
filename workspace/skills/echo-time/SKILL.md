# Example built-in skill (hand-written baseline for the registry).
# The self-improvement demo creates a *different* skill via the proposal loop.

---
name: echo-time
description: Return the current local time in a short sentence
triggers:
  - "what time is it"
  - "current time"
permissions:
  filesystem: none
  network: none
  shell: none
  browser: none
  credentials: none
enabled: true
---

# Echo Time

When the user asks for the current time, respond with the local time from the
`time.now` tool. Do not use shell or network.
