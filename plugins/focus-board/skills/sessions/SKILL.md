---
name: sessions
description: List CLI sessions that were lost to a closed terminal or reboot and how to resume them. Use when the user asks "which sessions", "lost sessions", "what was I working on", "resume", or types /focus-board:sessions.
---

# Sessions

Run:

```
node "${CLAUDE_PLUGIN_ROOT}/hooks/session-registry.js" list
```

Show the output as-is in chat (it is short). Do not publish an artifact.
Tell the user to run the printed `cd ... && claude --resume <id>` line in a terminal.
`--all` also lists open and cleanly closed sessions.

A lost session's name is the auto title unless `/rename` or `claude -n` was used.
