# Set up this home

For the agent doing the setup. Steps 1 to 3 only read. Leave `.env` and other secret files unopened.

1. **Look.** Confirm this repo is private on GitHub, and stop if it isn't. Run `scripts/status.sh` to find every repo on the machine. List the global instruction files agents load here, such as `~/.claude/CLAUDE.md`, `~/.claude/rules/` and `~/.codex/AGENTS.md`.
2. **Ask,** in one round with a recommended answer for each: which repos to include, what to call this home, and whether to replace the global files with `global-rules.md`.
3. **Show the plan:** the filled-in `AGENTS.md`, any global rule worth moving into a project's own `AGENTS.md`, and every file you would change. Wait for a yes.
4. **Fill in** every `{placeholder}` in `AGENTS.md` and `global-rules.md`. Past about 20 projects, group them into one file per area and link those files.
5. **Switch the global files,** if approved. Commit a copy of each old file here and push it first, then link each path to `global-rules.md`. Remove the copies in the next commit, so they stay in history.
6. **Finish.** Replace `README.md` with two lines about this home. Delete `SETUP.md`, `scripts/test-status.sh` and `.github/`. Commit and push.

Done when `grep -rn '{' *.md` finds no placeholder, every path in `AGENTS.md` exists, and `scripts/status.sh .` prints `ok`. Then tell the owner which work `scripts/status.sh` shows only on this machine.
