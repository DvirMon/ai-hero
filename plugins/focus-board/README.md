# focus-board

Shows what Claude is working on while a long session runs.

- A one-line band above the prompt: status, task, done/total, first decision
  or current step.
- `/board`: a pane with a status chip, decision cards, the step list, folded
  waits and unasked decisions, and the branch.
- Decisions: `needs` takes `{ question, options: [{ label, tradeoff }],
  recommended, why }` or a plain string. An option button fills the prompt box
  with `<question>: <label>`; it never sends, and keeps a typed draft.
- Status color always comes with a symbol and a word. Red needs you or
  blocked, amber waiting, blue in progress, green done or ready.
- `focus_update`: the tool Claude reports through.
- `focus-board:progress`: skill that keeps a live `progress.md`.
- `focus-board:report`: skill that publishes long results as one visual artifact page.
- Nudge hooks: a prompt hook hints at the report skill; the Stop hook blocks
  once when an answer is over 40 lines or 2000 chars with no artifact.
  `FOCUS_REPORT=off` disables both.
- Guard hooks: deny artifact publishing from subagents and creating a second
  report when a state file exists; SessionStart reminds Claude of the report.
- Session registry: hooks record each session in `~/.claude/state/sessions/`.
  A session is lost when it did not end cleanly, was active in the last 7 days
  and its process is gone. SessionEnd does not run when a terminal closes or
  the machine reboots, so the last hook or status line heartbeat counts.
  `FOCUS_SESSIONS=off` disables it.
- Board nudge: after 5 edit/Bash/agent/MCP calls with no `focus_update` or
`progress.md` write in a turn, a hook reminds Claude once. It never
blocks Stop. `FOCUS_BOARD_NUDGE=off` disables it.
- `/focus-board:sessions`: lists lost sessions with a resume line.
- `cc-sessions`: same list from a terminal (`--all`, `--json`). Put the plugin's
  `bin` folder on PATH. A new session shows up to 5 lost ones at startup.

One shared report per piece of work. The state file is
`~/.claude/focus-board/reports/<key>.json`. Only the orchestrating
session publishes; subagents return findings to it.

The board follows the last `progress.md` / `progress.log` that Claude edited,
or the `progressFile` passed to `focus_update`, and re-reads it every 3 seconds.
It runs `git` read-only and makes no network calls.

## Hooks

The plugin provides the band, the `/board` pane, the `focus_update` tool and
the skills. The hooks (`hooks/report-hooks.json`) are not wired by the plugin.
They are installed at user level by `scripts/wire-hooks.sh`, so they run even
when the plugin is not loaded. `bash scripts/wire-hooks.sh` adds them to
`~/.claude/settings.json`; `--remove` takes them out. `scripts/link.sh` runs it.

## Install

```
claude plugin install focus-board@ai-hero
```
