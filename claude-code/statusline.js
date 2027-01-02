#!/usr/bin/env node
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const DIM = '\x1b[2m', RESET = '\x1b[0m';
const CYAN = '\x1b[36m', MAGENTA = '\x1b[35m', YELLOW = '\x1b[33m';
const GREEN = '\x1b[32m', RED = '\x1b[31m', BLUE = '\x1b[34m';

function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8')); } catch { return {}; }
}

function git(args, cwd) {
  try {
    return execSync('git ' + args, {
      cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8',
    }).trim();
  } catch { return ''; }
}

function contextLimit(modelId) {
  return /\[1m\]|-1m\b/.test(modelId || '') ? 1000000 : 200000;
}

/**
 * Last main-chain assistant usage = current context size; summed usage across
 * every assistant entry (sidechains included) = session in/out totals.
 */
function readUsage(transcriptPath) {
  const result = { ctx: 0, totalIn: 0, totalOut: 0 };
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return result;
  let lines;
  try { lines = fs.readFileSync(transcriptPath, 'utf8').split('\n'); } catch { return result; }
  let latestFound = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]) continue;
    let entry;
    try { entry = JSON.parse(lines[i]); } catch { continue; }
    if (entry.type !== 'assistant') continue;
    const u = entry.message && entry.message.usage;
    if (!u) continue;
    const inTok = (u.input_tokens || 0)
      + (u.cache_creation_input_tokens || 0)
      + (u.cache_read_input_tokens || 0);
    const outTok = u.output_tokens || 0;
    result.totalIn += inTok;
    result.totalOut += outTok;
    if (!latestFound && !entry.isSidechain) {
      result.ctx = inTok + outTok;
      latestFound = true;
    }
  }
  return result;
}

function fmt(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return Math.round(n / 1000) + 'k';
  return String(n);
}

function pctColor(pct) {
  if (pct >= 85) return RED;
  if (pct >= 60) return YELLOW;
  return GREEN;
}

const data = readStdin();
const cwd = (data.workspace && data.workspace.current_dir) || data.cwd || process.cwd();
const modelName = (data.model && data.model.display_name) || 'claude';
const modelId = (data.model && data.model.id) || '';

const branch = git('rev-parse --abbrev-ref HEAD', cwd);
const isDirty = branch ? git('status --porcelain', cwd).length > 0 : false;

// Prefer the harness-reported context_window block (its context_window_size
// correctly reflects a 1M-token session even though data.model.id never
// carries a "[1m]"/"-1m" marker) — fall back to the transcript-derived
// heuristic only when that block is absent (older CLI versions).
const cw = data.context_window;
let ctx, totalIn, totalOut, limit, pct;
if (cw && typeof cw.context_window_size === 'number') {
  limit = cw.context_window_size;
  ctx = (cw.total_input_tokens || 0) + (cw.total_output_tokens || 0);
  totalIn = cw.total_input_tokens || 0;
  totalOut = cw.total_output_tokens || 0;
  pct = typeof cw.used_percentage === 'number'
    ? Math.min(100, Math.round(cw.used_percentage))
    : Math.min(100, Math.round((ctx / limit) * 100));
} else {
  limit = contextLimit(modelId);
  ({ ctx, totalIn, totalOut } = readUsage(data.transcript_path));
  pct = Math.min(100, Math.round((ctx / limit) * 100));
}

// --- Session registry: heartbeat + lost-session count. Never throws. ---
const HEARTBEAT_MS = 30000;
const LOST_WINDOW_MS = 7 * 24 * 3600 * 1000;
const NO_PID_GRACE_MS = 10 * 60 * 1000;
const MAX_SCAN = 200;

function claudeDir() {
  return path.join(os.homedir(), '.claude');
}

// Best effort: pid of the live CLI process, from ~/.claude/sessions/*.json.
function findPid(sessionId) {
  try {
    const dir = path.join(claudeDir(), 'sessions');
    for (const f of fs.readdirSync(dir).slice(0, MAX_SCAN)) {
      if (!f.endsWith('.json')) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (j && j.sessionId === sessionId && validPid(j.pid)) return j.pid;
      } catch { /* skip */ }
    }
  } catch { /* none */ }
  return undefined;
}

function heartbeat(regDir, sessionId, name, cwd, branch) {
  try {
    const file = path.join(regDir, `${sessionId}.json`);
    const now = Date.now();
    let rec = null;
    try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new */ }
    if (rec && typeof rec.lastSeen === 'number' && now - rec.lastSeen < HEARTBEAT_MS) return;
    if (!rec || typeof rec !== 'object') {
      rec = { sessionId, name: '', cwd: '', branch: '', startedAt: now, endedClean: false, endReason: '' };
    }
    if (!validPid(rec.pid)) {
      const pid = findPid(sessionId);
      if (pid !== undefined) rec.pid = pid;
    }
    if (name) rec.name = name;
    rec.cwd = cwd;
    rec.branch = branch || '';
    rec.lastSeen = now;
    fs.mkdirSync(regDir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(rec));
    try { fs.renameSync(tmp, file); } catch {
      // Windows: rename fails (EPERM/EBUSY) while another process reads the target.
      fs.writeFileSync(file, JSON.stringify(rec));
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  } catch { /* never break the statusline */ }
}

function validPid(p) {
  return Number.isInteger(p) && p > 0;
}

// EPERM = exists but not ours = alive. A live pid whose
// ~/.claude/sessions/<pid>.json names another session was reused.
function pidAlive(pid, id) {
  try { process.kill(pid, 0); } catch (e) { if (!e || e.code !== 'EPERM') return false; }
  try {
    const j = JSON.parse(fs.readFileSync(path.join(claudeDir(), 'sessions', `${pid}.json`), 'utf8'));
    return !(j && j.sessionId && j.sessionId !== id);
  } catch { return true; }
}

// Keep in sync with isLost() in plugins/focus-board/hooks/session-registry.js.
function countLost(regDir, currentId) {
  let n = 0;
  try {
    const now = Date.now();
    for (const f of fs.readdirSync(regDir).slice(0, MAX_SCAN)) {
      if (!f.endsWith('.json')) continue;
      try {
        const r = JSON.parse(fs.readFileSync(path.join(regDir, f), 'utf8'));
        if (!r || r.endedClean || r.sessionId === currentId) continue;
        if (typeof r.lastSeen !== 'number' || !(now - r.lastSeen < LOST_WINDOW_MS)) continue;
        if (validPid(r.pid) ? pidAlive(r.pid, r.sessionId) : now - r.lastSeen <= NO_PID_GRACE_MS) continue;
        n++;
      } catch { /* malformed: ignore */ }
    }
  } catch { /* no dir */ }
  return n;
}

const sessionId = data.session_id || '';
const sessionName = data.session_name || '';
const trackSessions = process.env.FOCUS_SESSIONS !== 'off';
const regDir = path.join(claudeDir(), 'state', 'sessions');
if (sessionId && trackSessions) heartbeat(regDir, sessionId, sessionName, cwd, branch);
const lost = trackSessions ? countLost(regDir, sessionId) : 0;

const segments = [];
if (sessionId) {
  const shortId = sessionId.slice(0, 8);
  const nm = sessionName.length > 28 ? sessionName.slice(0, 27) + '…' : sessionName;
  segments.push(nm
    ? `\x1b[1m${CYAN}${nm}${RESET} ${DIM}${shortId}${RESET}`
    : `${DIM}${shortId}${RESET}`);
}
if (branch) segments.push(`${MAGENTA}⎇ ${branch}${isDirty ? '*' : ''}${RESET}`);
segments.push(`${BLUE}${modelName}${RESET}`);
if (ctx) segments.push(`${pctColor(pct)}${pct}% ctx${RESET} ${DIM}(${fmt(ctx)}/${fmt(limit)})${RESET}`);
if (totalIn || totalOut) {
  segments.push(`${CYAN}↑${fmt(totalIn)}${RESET} ${YELLOW}↓${fmt(totalOut)}${RESET}`);
}
// `cc-sessions` lists the lost sessions counted here.
if (lost > 0) segments.push(`${YELLOW}⚠ ${lost} lost${RESET}`);

process.stdout.write(segments.join(`${DIM} | ${RESET}`));
