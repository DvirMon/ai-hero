#!/usr/bin/env node
'use strict';
// Nudges Claude to publish long answers as one visual report.
// Usage: node report-nudge.js <stop|prompt>  (hook JSON on stdin).
// Fails open: any error -> exit 0, no output. FOCUS_REPORT=off disables.

const fs = require('fs');

const TRIGGER = /\b(report|audit|summary|summari[sz]e|findings|overview|dashboard|review|compare|comparison|status|research|discovery)\b/i;
const ARTIFACT_TOOL = /publish_files|publish_version|edit_version|artifact/i;
const MAX_CHARS = 2000;
const MAX_LINES = 40;

const PROMPT_TEXT =
  'If your answer will be long (more than 30 lines, or a table, ranking, numbers or options), ' +
  'invoke skill focus-board:report and publish one visual artifact (reuse the existing report ' +
  'for this work). Reply with the link and a 2-3 line summary only.';

const BLOCK_REASON =
  'Long answer with no report artifact. Invoke skill focus-board:report, publish/update the one ' +
  'visual report for this work, then reply again with only the link and a 2-3 line summary. ' +
  'Keep code, diffs and errors in chat. If a report is not possible, say so in one line and ' +
  'repeat your answer.';

function readTranscript(path) {
  if (typeof path !== 'string' || !fs.existsSync(path)) return [];
  const entries = [];
  for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch { /* skip bad line */ }
  }
  return entries;
}

const blocksOf = (e) => {
  const c = e && e.message && e.message.content;
  return Array.isArray(c) ? c : typeof c === 'string' ? [{ type: 'text', text: c }] : [];
};
const roleOf = (e) => (e && (e.type || (e.message && e.message.role))) || '';
const textOf = (e) => blocksOf(e).filter((b) => b.type === 'text').map((b) => b.text).join('\n');

// A real user turn has text, not just tool_result blocks.
const isRealUser = (e) => roleOf(e) === 'user' && textOf(e).trim() !== '';

function lastAssistantText(input, entries) {
  if (typeof input.last_assistant_message === 'string') return input.last_assistant_message;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (roleOf(entries[i]) === 'assistant') {
      const t = textOf(entries[i]);
      if (t.trim()) return t;
    }
  }
  return '';
}

function turnUsedReport(entries) {
  let start = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (isRealUser(entries[i])) { start = i + 1; break; }
  }
  return entries.slice(start).some((e) =>
    blocksOf(e).some((b) => b.type === 'tool_use' && (
      ARTIFACT_TOOL.test(b.name || '') ||
      (b.name === 'Skill' && String((b.input || {}).skill || '').includes('report'))
    )));
}

function main() {
  if (String(process.env.FOCUS_REPORT || '').toLowerCase() === 'off') return;
  const mode = process.argv[2];
  const raw = fs.readFileSync(0, 'utf8');
  const input = raw.trim() ? JSON.parse(raw) : {};

  if (mode === 'prompt') {
    if (typeof input.prompt === 'string' && TRIGGER.test(input.prompt)) {
      console.log(JSON.stringify({
        hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: PROMPT_TEXT },
      }));
    }
    return;
  }

  if (mode !== 'stop' || input.stop_hook_active === true) return;

  const entries = readTranscript(input.transcript_path);
  const message = lastAssistantText(input, entries);
  const prose = message.replace(/```[\s\S]*?```/g, '');
  const lines = prose.split('\n').filter((l) => l.trim() !== '').length;
  if (prose.length <= MAX_CHARS && lines <= MAX_LINES) return;
  if (message.includes('claude.ai/') || turnUsedReport(entries)) return;

  console.log(JSON.stringify({ decision: 'block', reason: BLOCK_REASON }));
}

try { main(); } catch { /* fail open */ }
process.exit(0);
