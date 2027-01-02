# focus-board

Shows what Claude is working on while a long session runs.

- A band above the prompt: task, readiness, first thing it needs, progress.
- `/board`: a pane with needs, waits, unasked decisions and the branch.
- `focus_update`: the tool Claude reports through.
- `focus-board:progress`: skill that keeps a live `progress.md`.
- `focus-board:report`: skill that publishes long results as one visual artifact page.
- Nudge hooks: a prompt hook hints at the report skill; the Stop hook blocks
  once when an answer is over 40 lines or 2000 chars with no artifact.
  `FOCUS_REPORT=off` disables both.
- Guard hooks: deny artifact publishing from subagents and creating a second
  report when a state file exists; SessionStart reminds Claude of the report.

One shared report per piece of work. The state file is
`~/.claude/focus-board/reports/<key>.json`. Only the orchestrating
session publishes; subagents return findings to it.

The board follows the last `progress.md` / `progress.log` that Claude edited,
or the `progressFile` passed to `focus_update`, and re-reads it every 3 seconds.
It runs `git` read-only and makes no network calls.

## Install

```
claude plugin install focus-board@ai-hero
```
