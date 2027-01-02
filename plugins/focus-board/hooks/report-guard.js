#!/usr/bin/env node
'use strict';
// Enforces "one shared report, orchestrator is the only writer".
// Usage: node report-guard.js <guard|session>  (hook JSON on stdin).
//   guard   PreToolUse: deny artifact writes from subagents, and
//           creating a second report when a state file has a slug.
//   session SessionStart: tell Claude a shared report already exists.
// Fails open: any error -> exit 0, no output. FOCUS_REPORT=off disables.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const WRITE_TOOL = /publish_files|publish_version|edit_version|(^|__)artifact$/i;
const CREATE_TOOL = /publish_files|publish_version/i;

const SUBAGENT_REASON =
  'Subagents do not publish reports. Return your findings to the orchestrating session, ' +
  'which updates the one shared report (skill focus-board:report).';

const lastPart = (p) => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop().toLowerCase();

function reportKey(cwd) {
  const dir = cwd || process.cwd();
  try {
    const root = execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
    }).trim();
    if (root) return lastPart(root);
  } catch { /* not a git repo */ }
  return lastPart(dir);
}

function readState(cwd) {
  const file = path.join(os.homedir(), '.claude', 'focus-board', 'reports', reportKey(cwd) + '.json');
  if (!fs.existsSync(file)) return null;
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  return state && typeof state.slug === 'string' && state.slug ? state : null;
}

const deny = (reason) => console.log(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  },
}));

function main() {
  if (String(process.env.FOCUS_REPORT || '').toLowerCase() === 'off') return;
  const mode = process.argv[2];
  const raw = fs.readFileSync(0, 'utf8');
  const input = raw.trim() ? JSON.parse(raw) : {};

  if (mode === 'session') {
    const s = readState(input.cwd);
    if (!s) return;
    console.log(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext:
          `A shared report exists for this work: ${s.title || s.slug} (artifact slug ${s.slug}, ` +
          `source ${s.source || 'unknown'}). Update it with skill focus-board:report; do not create another.`,
      },
    }));
    return;
  }

  if (mode !== 'guard') return;
  const tool = String(input.tool_name || '');
  if (!WRITE_TOOL.test(tool)) return;

  // agent_id is set only when the hook fires inside a subagent.
  if (input.agent_id) return deny(SUBAGENT_REASON);

  const ti = input.tool_input || {};
  if (!CREATE_TOOL.test(tool) || ti.slug) return;
  const s = readState(input.cwd);
  if (!s) return;
  deny(
    `A report already exists for this work (slug ${s.slug}). Update it: get_artifact, then ` +
    'edit_version or publish_files with base_version. Delete the state file only if the user wants a new report.');
}

try { main(); } catch { /* fail open */ }
process.exit(0);
