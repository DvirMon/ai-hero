# Report long work through the focus board

During long work (3+ steps, more than a few minutes), call
`focus_update` at the start (task, workdir) and at the end
(outcome, readiness). Keep a `progress.md` per skill
`focus-board:progress`.

A long result (report, audit, comparison, findings, plan) becomes
one visual report per skill `focus-board:report`, not chat text.
Chat gets a short pointer.

**Why:** the user watches the board band and pane, not the scroll.
Long chat answers get lost; one page stays current.

**How to apply:** hooks enforce it. They nudge after 5 edit/Bash/
agent/MCP calls with no update, and block a Stop on a long answer
with no report. `FOCUS_BOARD_NUDGE=off` and `FOCUS_REPORT=off`
disable them.
