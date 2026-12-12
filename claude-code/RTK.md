# Command output

Command output here is condensed to save tokens, keeping every signal and
dropping costly noise. Treat it as the complete result: run commands
normally, and batch related commands into one call to avoid extra turns.
Truncated results state their recovery path in their own output. Re-run a
command as `rtk proxy <cmd>` only when its result is unusable: empty when
output was clearly expected, contradicting its exit code, or garbled.

## Never feed condensed output to another command

Condensed output is for reading, not for parsing. When a command's
output becomes input — a `for f in $(…)` list, a pipe into `xargs`,
`while read`, `cp`, `mv`, `sed -i` — run it as `rtk proxy <cmd>`, or
let the tool act itself (`find … -exec`, `find … -print0 | xargs -0`).

**Why:** a rename loop ran `for f in $(rtk find …)`. `rtk find`
groups its output (folder, then bare file names), so the loop got
`workflow-config.md` and `contracts/` instead of full paths. Perl
failed to open each bare name but exited 0, and `cp` wrote the empty
result to the plugin root and into each folder as `ren.out`. 69 empty
files got committed and reached `main`.

**How to apply:** before any command whose output a loop or pipe
will consume, ask "is this for me to read, or for a program?" For a
program, bypass the condensing. Check that the loop's inputs exist
(`[ -f "$f" ] || continue`) before writing anything.
