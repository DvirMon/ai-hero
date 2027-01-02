#!/usr/bin/env node
// Session registry: one JSON file per session in ~/.claude/state/sessions/.
// Modes (argv[2]): start | touch | end (hook stdin JSON) | list [--all] [--json].
// Fails open: never throws, always exits 0. FOCUS_SESSIONS=off disables.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const DAY = 864e5;
// Same home as statusline.js (USERPROFILE on Windows, HOME elsewhere).
const home = () => os.homedir();
const dir = () => path.join(home(), '.claude', 'state', 'sessions');
const file = (id) => path.join(dir(), String(id).replace(/[^\w.-]/g, '_') + '.json');

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function save(id, patch) {
  fs.mkdirSync(dir(), { recursive: true });
  const cur = readJson(file(id)) || {};
  const next = { sessionId: id, name: '', cwd: '', branch: '', pid: 0, startedAt: Date.now(),
    lastSeen: 0, endedClean: false, endReason: '', ...cur, ...patch };
  const tmp = file(id) + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next));
  try { fs.renameSync(tmp, file(id)); } catch {
    // Windows: rename fails (EPERM/EBUSY) while another process reads the target.
    fs.writeFileSync(file(id), JSON.stringify(next));
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  return next;
}

function branchOf(cwd) {
  try {
    return execFileSync('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD'],
      { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return ''; }
}

// Undocumented, best effort: ~/.claude/sessions/<pid>.json
function pidOf(id) {
  try {
    const d = path.join(home(), '.claude', 'sessions');
    for (const f of fs.readdirSync(d)) {
      const j = readJson(path.join(d, f));
      if (j && j.sessionId === id && validPid(j.pid)) return j.pid;
    }
  } catch { /* ignore */ }
  return 0;
}

const validPid = (p) => Number.isInteger(p) && p > 0;

// EPERM = exists but not ours = alive. A live pid whose
// ~/.claude/sessions/<pid>.json names another session was reused.
function alive(pid, id) {
  try { process.kill(pid, 0); } catch (e) { if (e.code !== 'EPERM') return false; }
  const j = readJson(path.join(home(), '.claude', 'sessions', pid + '.json'));
  return !(j && j.sessionId && j.sessionId !== id);
}

// Keep in sync with countLost() in claude-code/statusline.js.
function isLost(e, now, currentId) {
  if (!e || e.endedClean || e.sessionId === currentId) return false;
  if (typeof e.lastSeen !== 'number' || !(now - e.lastSeen < 7 * DAY)) return false;
  return validPid(e.pid) ? !alive(e.pid, e.sessionId) : now - e.lastSeen > 10 * 60 * 1000;
}

function all() {
  try {
    return fs.readdirSync(dir()).filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(dir(), f))).filter((e) => e && e.sessionId);
  } catch { return []; }
}

function prune(now) {
  try {
    for (const f of fs.readdirSync(dir())) {
      const p = path.join(dir(), f);
      const e = readJson(p);
      // Unreadable files may be mid-write by another process: drop them only when old.
      const stale = e ? now - (e.lastSeen || 0) > 30 * DAY : now - fs.statSync(p).mtimeMs > DAY;
      if (stale) fs.unlinkSync(p);
    }
  } catch { /* ignore */ }
}

function ago(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  if (m < 1440) return Math.floor(m / 60) + 'h ago';
  return Math.floor(m / 1440) + 'd ago';
}

const label = (e) => e.name || e.sessionId.slice(0, 8);
const base = (p) => path.basename(p || '') || '-';
const resume = (e) => `cd "${e.cwd}" && claude --resume ${e.sessionId}`;
const byNewest = (a, b) => b.lastSeen - a.lastSeen;

function runHook(mode, input, now) {
  const id = input.session_id;
  if (!id) return;
  const cur = readJson(file(id)) || {};
  const patch = { lastSeen: now };
  if (mode === 'end') {
    // No git here: SessionEnd hooks share a 1.5 s budget.
    const r = input.reason || '';
    patch.endReason = r;
    patch.endedClean = ['clear', 'resume', 'logout', 'prompt_input_exit'].includes(r);
  } else {
    patch.cwd = input.cwd || cur.cwd || process.cwd();
    patch.branch = branchOf(patch.cwd) || cur.branch || '';
    // A resumed session runs in a new process: always refresh the pid on start.
    if (mode === 'start' || !validPid(cur.pid)) patch.pid = pidOf(id);
    if (mode === 'start') { patch.endedClean = false; patch.endReason = ''; }
  }
  if (input.session_title) patch.name = input.session_title;
  if (!cur.startedAt) patch.startedAt = now;
  save(id, patch);

  if (mode === 'start' && input.source === 'startup') {
    prune(now);
    const lost = all().filter((e) => isLost(e, now, id)).sort(byNewest);
    if (!lost.length) return;
    const out = [`${lost.length} sessions from before were lost (closed terminal or reboot):`];
    for (const e of lost.slice(0, 5)) {
      out.push(`  ${label(e)} · ${base(e.cwd)} · ${e.branch || '-'} · ${ago(now - e.lastSeen)}`);
      out.push(`    ${resume(e)}`);
    }
    out.push('Full list: cc-sessions');
    // systemMessage is shown to the user, not added to Claude's context.
    // Exit-0 stderr is not shown at all; plain stdout would become context.
    process.stdout.write(JSON.stringify({ systemMessage: out.join('\n') }) + '\n');
  }
}

function runList(args, now) {
  prune(now);
  const showAll = args.includes('--all');
  const rows = all().filter((e) => showAll || isLost(e, now)).sort(byNewest)
    .map((e) => ({ ...e, state: isLost(e, now) ? 'lost' : e.endedClean ? 'closed' : 'open' }));
  if (args.includes('--json')) return console.log(JSON.stringify(rows, null, 2));
  if (!rows.length) return console.log(showAll ? 'No sessions recorded.' : 'No lost sessions.');
  for (const e of rows) {
    console.log(`${label(e)} | ${base(e.cwd)} | ${e.branch || '-'} | ${e.state} | ${ago(now - e.lastSeen)}`);
    console.log(`  ${resume(e)}`);
  }
}

function main() {
  const mode = process.argv[2];
  const now = Date.now();
  if (process.env.FOCUS_SESSIONS === 'off') return;
  if (mode === 'list') return runList(process.argv.slice(3), now);
  if (!['start', 'touch', 'end'].includes(mode)) return;
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')) || {}; } catch { return; }
  runHook(mode, input, now);
}

try { main(); } catch { /* fail open */ }
// exitCode, not exit(): exit() can cut piped stdout short.
process.exitCode = 0;
