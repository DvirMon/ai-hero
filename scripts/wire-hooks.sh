#!/usr/bin/env bash
# Wire the focus-board hooks into ~/.claude/settings.json so they run
# without the plugin. Source: plugins/focus-board/hooks/report-hooks.json;
# ${CLAUDE_PLUGIN_ROOT} is rewritten to this repo's absolute path.
# An entry is identified by event + matcher + command; only missing ones
# are added, nothing else in settings.json is touched. Idempotent.
# settings.json is backed up to ~/.claude/backups/settings-<timestamp>.json.
#   bash scripts/wire-hooks.sh            add missing entries
#   bash scripts/wire-hooks.sh --remove   delete entries whose command
#                                         contains /plugins/focus-board/hooks/
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLAUDE="$HOME/.claude"
SETTINGS="$CLAUDE/settings.json"
SOURCE="$REPO/plugins/focus-board/hooks/report-hooks.json"
MODE=add
[ "${1:-}" = "--remove" ] && MODE=remove

# First interpreter that actually runs (Windows Store alias safe).
find_python() {
  local bin
  for bin in python3 python; do
    "$bin" -c 'import sys' >/dev/null 2>&1 && { echo "$bin"; return; }
  done
}

py="$(find_python)"
[ -n "$py" ] || { echo "no working python found" >&2; exit 1; }
[ -f "$SOURCE" ] || { echo "missing $SOURCE" >&2; exit 1; }

# Forward-slash repo path (C:/... on Windows Git Bash).
ROOT="$REPO"
command -v cygpath >/dev/null 2>&1 && ROOT="$(cygpath -m "$REPO")"

mkdir -p "$CLAUDE/backups"
[ -f "$SETTINGS" ] && cp "$SETTINGS" "$CLAUDE/backups/settings-$(date +%Y%m%d-%H%M%S).json"

"$py" -I - "$SETTINGS" "$SOURCE" "$ROOT/plugins/focus-board" "$MODE" <<'PY'
import json, os, sys
settings, source, root, mode = sys.argv[1:5]
MARK = "/plugins/focus-board/hooks/"
data = json.load(open(settings, encoding="utf-8")) if os.path.exists(settings) else {}
hooks = data.setdefault("hooks", {})

def cmds(entry):
    return [h.get("command", "") for h in entry.get("hooks", [])]

if mode == "remove":
    removed = 0
    for event in list(hooks):
        kept = []
        for entry in hooks[event]:
            keep = [h for h in entry.get("hooks", []) if MARK not in h.get("command", "")]
            removed += len(entry.get("hooks", [])) - len(keep)
            if keep:
                kept.append({**entry, "hooks": keep})
            elif not entry.get("hooks"):
                kept.append(entry)
        if kept:
            hooks[event] = kept
        else:
            del hooks[event]
    if not hooks:
        del data["hooks"]
    print("removed %d focus-board hook(s)" % removed)
else:
    src = json.load(open(source, encoding="utf-8"))["hooks"]
    added = 0
    for event, entries in src.items():
        target = hooks.setdefault(event, [])
        for entry in entries:
            matcher = entry.get("matcher")
            for h in entry["hooks"]:
                h = {**h, "command": h["command"].replace("${CLAUDE_PLUGIN_ROOT}", root)}
                group = next((t for t in target if t.get("matcher") == matcher
                              and any(MARK in c for c in cmds(t))), None)
                if any(h["command"] == c for t in target if t.get("matcher") == matcher for c in cmds(t)):
                    continue
                if group is None:
                    group = {"hooks": []}
                    if matcher is not None:
                        group["matcher"] = matcher
                    target.append(group)
                group["hooks"].append(h)
                added += 1
                print("added %s [%s] %s" % (event, matcher or "*", h["command"]))
    print("added %d focus-board hook(s)" % added if added else "focus-board hooks already present")
json.dump(data, open(settings, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
PY
