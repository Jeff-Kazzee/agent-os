# One job, start to finish

1. **Start:** make a worktree at `~/workspace/<repo>-<task>`, from the branch the project merges into. With no commits yet, work in the project's folder.
2. **Work:** follow the project's own rules.
3. **Back up:** push to GitHub, without secrets or private data. If there is no repo, ask the owner before creating a private one.
4. **Check:** `scripts/status.sh <worktree>` prints `ok`. Look at any ignored files it lists, because step 5 deletes them.
5. **Clean up:** remove the worktree without `--force`, plus the temp files and processes you made.

If step 4 can't pass, leave the work in place and tell the owner why.
