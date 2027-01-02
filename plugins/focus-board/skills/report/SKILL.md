---
name: report
description: Publish the result of long work as one visual report (a claude.ai artifact) instead of a long text answer, and keep that one report up to date. Invoke it yourself, without being asked, when you are about to give the user a report, audit, review, comparison, findings list, research or discovery result, plan, or the final result of a long or multi-step session, and whenever the answer would be more than about 30 lines or hold a table, ranking, numbers or several options. Also when the user says "report", "summary", "overview", "dashboard", "show me", or types /focus-board:report. Skip it for short answers, yes/no, one command, a code diff or an error message.
argument-hint: "[what the report covers, or the artifact link to update]"
---

# Visual report

The user wants to see the result, not read it. Publish one artifact page
and reply in chat with only its link and a 2-3 line summary. The page
shows the decision first and keeps every detail one click away.

## 1. One report per piece of work

Several sessions and subagents may work on the same thing. They share
**one** report. The session that talks to the user (the orchestrator)
is the only writer. Subagents never publish: they return findings in
their reports and the orchestrator folds them in. Hooks enforce these
rules; obey a denial, do not work around it.

Before publishing, find the existing report:

1. State file: `~/.claude/focus-board/reports/<key>.json`, where `<key>`
   is the git root folder name, else the working folder name, lower case.
   Shape: `{"slug": "<artifact slug>", "title": "...", "source": "<absolute path of report.html>"}`.
2. The user gave an artifact link: use its slug.
3. Neither: create a new artifact, then write the state file.

Keep the page source at `source` (next to the state file, `<key>.html`).
Never commit it. Edit that file, then republish. Do not rebuild the page
from memory: the file is the source of truth.

## 2. Publish

Tools come from the `claude-artifacts` server (`mcp__claude-artifacts__*`).
Load their schemas with ToolSearch if they are deferred.

| Step | Call |
|---|---|
| First time | `guide` (topics `pages`, `design`, and `diagrams` when the page has a diagram), then `publish_files` with `index.html` |
| Update | `get_artifact` for the live `version` and `read` value, then `edit_version` for a small change, or `publish_files` with `base_version` |
| Conflict | Someone else published. `read_artifact`, merge your change into the live page, publish again. Never force |

If a skill named `artifact-design`, `dataviz` or `artifact-diagramming`
is available, load it before writing the page. No artifact tools
available: write the same page to `source` and give the user the path.

Sharing is the user's call. Publish private and say so. Never put
secrets, tokens or personal data on the page.

## 3. What goes on the page

Read `references/layout.md` for the design rules and the content-to-visual
table. Start from `references/template.html`.

Order, top to bottom:

1. **Verdict.** One line, plain words: what happened and where it stands.
   A status chip next to it (done, needs you, blocked, in progress).
2. **Needs you.** The 1-5 decisions or actions only the user can take,
   ranked, each with your recommendation. Empty: say "Nothing needs you".
3. **Key numbers.** Up to 4 stat tiles. One chart or diagram at most, and
   only when it shows something text cannot.
4. **Findings or result.** Ranked cards, most important first, 5-7 shown.
   The rest sit behind "Show N more".
5. **Details, collapsed.** One `<details>` per topic, each with a one-line
   summary in the closed state: reasoning, options considered, research
   and sources, full tables, raw logs, what was not checked.
6. **Footer.** Branch or scope, date, what the report is based on.

Nothing is dropped. Anything that would crowd the top goes in section 5.

## 4. Keep it alive

Update the same artifact, with a one-line change note in the footer:

- A step or subagent finishes and changes the verdict, a number or a ranking.
- The user answers a "Needs you" item: mark it decided, with the answer.
- The plan changes or work is blocked.

Do not republish for wording tweaks. If the work also keeps a
`progress.md` (see `focus-board:progress`), the report is the result
view and the progress file is the live step view. Link neither to the
other; do not duplicate the step table on the page.

## 5. Reply in chat

```
<Verdict in one sentence.>
<artifact link>
Needs you: <the top item, or "nothing">.
```

No tables, no findings list, no recap of the page. After publishing,
set `readiness` in `focus_update` if the board is on.

## Gaps this skill cannot close

- The Stop hook (`hooks/report-nudge.js`) only nudges once per turn. A
  long answer that slips through is your miss: publish, then reply again.
- The artifact is a snapshot of what you knew when you published. Say
  what you did not check.
