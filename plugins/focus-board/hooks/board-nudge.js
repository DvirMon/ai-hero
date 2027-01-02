#!/usr/bin/env node
'use strict';
// Reminds Claude to report through focus_update during long work.
// Usage: node board-nudge.js <start|prompt|tool|stop>  (hook JSON on stdin).
// Fails open: any error -> exit 0, no output. FOCUS_BOARD_NUDGE=off disables.

const fs = require('fs');
const os = require('os');
const path = require('path');

const THRESHOLD = 5;
const COUNTED = new Set(['Edit', 'Write', 'NotebookEdit', 'Bash', 'Agent', 'Task']);
const PROGRESS_FILE = /^progress\.(md|log)$/;

const NUDGE =
  'Long work with no focus board update. Call focus_update now (task, workdir, decided, needs, ' +
  'waiting) and keep a progress.md per skill focus-board:progress; call focus_update again with ' +
  'readiness when you finish.';
const STOP_REASON =
  'Work finished without a focus board update. Call focus_update with the outcome and readiness ' +
  '(not-yet | open-mr | merge), then reply again briefly.';

const START =
  'Focus board: when you start real work (3+ steps), call focus_update with the task and workdir, ' +
  'keep a progress.md per skill focus-board:progress, and call focus_update with readiness when you finish.';

const dir = path.join(os.homedir(), '.claude', 'state', 'board-nudge');
const fresh = () => ({ calls: 0, updated: false, nudged: false });

function load(file) {
  try { return { ...fresh(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return fresh(); }
}

function save(file, state) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
}

const isFocus = (n) => n === 'mcp__focus-board__focus_update' || n.endsWith('__focus_update');
const isArtifact = (n) => /artifact/i.test(n);

function main() {
  if (String(process.env.FOCUS_BOARD_NUDGE || '').toLowerCase() === 'off') return;
  const mode = process.argv[2];
  const raw = fs.readFileSync(0, 'utf8');
  const input = raw.trim() ? JSON.parse(raw) : {};
  if (mode === 'start') {
    console.log(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: START },
    }));
    return;
  }
  if (input.agent_id) return;
  const sid = String(input.session_id || '').replace(/[^\w.-]/g, '');
  if (!sid) return;
  const file = path.join(dir, `${sid}.json`);

  if (mode === 'prompt') return save(file, fresh());

  const state = load(file);
  if (mode === 'stop') {
    if (state.calls >= THRESHOLD && !state.updated && input.stop_hook_active !== true) {
      console.log(JSON.stringify({ decision: 'block', reason: STOP_REASON }));
    }
    return;
  }

  if (mode !== 'tool') return;
  const name = String(input.tool_name || '');
  const target = String((input.tool_input || {}).file_path || '');
  if (isFocus(name) || ((name === 'Write' || name === 'Edit') && PROGRESS_FILE.test(path.basename(target)))) {
    state.updated = true;
  } else if (COUNTED.has(name) || (name.startsWith('mcp__') && !isArtifact(name))) {
    state.calls++;
  } else {
    return;
  }
  const nudge = state.calls >= THRESHOLD && !state.updated && !state.nudged;
  if (nudge) state.nudged = true;
  save(file, state);
  if (nudge) {
    console.log(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: NUDGE },
    }));
  }
}

try { main(); } catch { /* fail open */ }
process.exit(0);
