# focus-board

Shows what Claude is working on while a long session runs.

- A band above the prompt: task, readiness, first thing it needs, progress.
- `/board`: a pane with needs, waits, unasked decisions and the branch.
- `focus_update`: the tool Claude reports through.
- `focus-board:progress`: skill that keeps a live `progress.md`.

The board follows the last `progress.md` / `progress.log` that Claude edited,
or the `progressFile` passed to `focus_update`, and re-reads it every 3 seconds.
It runs `git` read-only and makes no network calls.

## Install

```
claude plugin install focus-board@ai-hero
```
