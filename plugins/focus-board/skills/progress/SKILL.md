---
name: progress
description: Keep a live progress.md that the focus board follows, so the user can watch long work step by step. Invoke it yourself, without being asked, BEFORE the first step of any work with 3 or more steps that will take more than a few minutes - a multi-file change, a migration, an audit, a batch over many items, several subagents, a long background script - and when you start or resume a skill or workflow that already keeps a progress.md or progress.log (such as sdlc:implement). Also when work that looked short grows, or the user says "track this", "show progress", "live progress", "how far are you". Skip it for one-step edits and questions.
argument-hint: "[what to track, or the path of an existing progress file]"
---

# Live progress

The user sees only your final message and the focus board. The board
re-reads the progress file every 3 seconds, so the file is their only
live view of the work. A stale file is worse than none: it tells them
something false. You own it from the first step to the last.

## 1. Pick the file

**The workflow already has one.** Use that file. Keep its format and its
writer: if the workflow says a script or one agent writes it, never edit
it yourself. Only put it on the board (section 3) and check that it moves.
Never create a second file for the same work.

**It has none.** Create `progress.md`, with exactly that name:

| Work | Folder |
|---|---|
| Belongs to a ticket | `docs/work/<ticket-slug>/runs/<task>/` |
| Anything else | `<session scratchpad>/<task>/` |

Do not write in the ticket's tasks folder; that `progress.md` belongs to
the task plan. Never commit a file created here.

## 2. Write it before the first step

```markdown
# Move alert styles to tokens

| Step | Status | Now |
|---|---|---|
| Find old class names | ✅ done | 14 found |
| Replace them | ▶ in progress | file 6 of 14, drawer.scss |
| Lint changed files | ⬚ pending | |
```

- The `#` heading is the title on the board. Name the work, in plain words.
- One row per step the user would recognise, 3 to 12 rows. For a batch,
  use one row per item, or one row with the count in `Now` when there
  are more than about 12.
- The board shows `Step` and `Now` of the first blocked row, else the
  first one in progress, on one line. Put the live detail in `Now`.
- `Now` never holds a secret, a token or personal data.

Status words the board understands:

| Status | Meaning |
|---|---|
| `⬚ pending` | Not started |
| `▶ in progress` | Being worked on |
| `✅ done` | Finished |
| `⛔ blocked: <why>` | Cannot go on; shown in red with the reason |
| `⏭ skipped` | Left out of the total |

What breaks the reading:

- A renamed `Status` column, or a `|` inside a cell (write `\|`).
- A second `Status` table: the board reads only the first.

## 3. Put it on the board

`Write` and `Edit` on a file named `progress.md` or `progress.log` add it
automatically. Call `focus_update` with `progressFile` (absolute path)
when a script or Bash wrote the file, when it has another name, or when
you resume it in a new session. No `focus_update` tool: keep the file
anyway and give the user its path.

## 4. Update it while you work

Update as part of each step, not in one batch at the end:

1. **Step starts:** set its row to `▶ in progress`.
2. **During a step:** refresh `Now` after each item or finding. Before a
   long command or subagent, write what is running and how long it may
   take.
3. **Step ends:** set `✅ done` with the result in `Now`, and start the
   next row in the same edit.
4. **Plan changes:** add, split or skip rows at once. Never delete a row
   to make the count look better.
5. **Blocked:** set `⛔ blocked: <why>`. If the user must act, add it to
   `needs` in `focus_update` too. Clear both when it is resolved.

`✅ done` means checked. Finished but unchecked work stays
`▶ in progress`, with `not verified` in `Now`.

**Subagents:** you are the only writer. Give each one its own row, set
the rows to in progress when you dispatch, and update each row when its
report arrives. Do not let several agents edit the file: they overwrite
each other. If one agent runs a long multi-step job, give it its own
`progress.md` in its own folder and tell it to follow this skill. The
board shows one file: the last one written.

**Long scripts:** you cannot edit while a foreground command runs. For a
script you may change, let it append to a `progress.log` in its run
folder, then follow that path:

```
title: Capture pages
capture head 17/38
done
```

One line per item with a count. The last line is `done` or
`failed: <why>`. Otherwise run it in the
background and refresh `Now` from its output when you are called back.

## 5. Finish

Before the final message, read the file once and make it true:

- Every row is `✅ done`, `⏭ skipped` or `⛔ blocked: <why>`. When all are
  done, the board drops the file at the next task.
- Stopping early: mark the current row `⛔ blocked: stopped, <why>`, so it
  does not look like it is still running.
- Set `readiness` in `focus_update`, and give the user the outcome. Do
  not repeat the table in chat.

**Resuming:** if a file for this work exists, continue it. Check each
in-progress row against the real state first; the last session may have
stopped halfway.
