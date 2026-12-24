# Agent OS

One private repo where your coding agents start, for every project you have. It tells them where each project lives, how a job starts and ends, and what isn't backed up yet.

It is a few short Markdown files and one script. Your projects stay in their own repos, and their own rules come first.

## Optional Windows desktop

[Agent OS Desktop](desktop/README.md) opens Workbench and Focus in a dedicated window. Choose project folders, browse and preview text, and open Explorer or Notepad. It starts with fictional tasks. Connecting an existing local Home board is optional. Your folders and private profile stay outside the distributable code.

In PowerShell 7 with Node.js 22.13+ and Chrome or Edge, review and run `./desktop/tools/Install-Desktop.ps1`. Open **Agent OS Desktop** from Start. The original template workflow below works independently.

## Set it up

1. Click **Use this template** on GitHub and make your copy **private**. It will list your projects and folders.
2. Clone your copy, open your agent in it, and say:

   ```text
   Read SETUP.md and set this up for me.
   ```

Your agent finds your repos, asks what to include, and shows you the plan before it changes anything.

You need `git`, `bash`, and the [GitHub CLI](https://cli.github.com) signed in. On Windows, use WSL.

## What's inside

| File | What it does |
|---|---|
| `AGENTS.md` | The map: one line per project, and where to go for each kind of task |
| `CONTEXT.md` | The five steps of a job, from a fresh worktree to a clean machine |
| `global-rules.md` | Four lines that every agent on the machine loads |
| `scripts/status.sh` | Compares every repo on the machine with GitHub and lists what exists only there |
| `CLAUDE.md` | One line, so Claude Code reads `AGENTS.md` |
| `SETUP.md` | Setup steps for your agent, deleted when setup is done |

## Why so little

Good models don't need pages of instructions, and global rules end up fighting the rules of each project. So the global file covers only what holds everywhere, and agents read the rest when a task needs it.

## Credit

- [The Home Repo pattern](https://www.aihero.dev/the-home-repo-pattern) by Matt Pocock
- [Interpretable Context Methodology](https://github.com/RinDig/Interpretable-Context-Methodology) by Jake Van Clief and David McDermott

## The earlier Agentic OS

This repo used to hold a chat and approval board for agents. That version is still available at the [`v0.1.0` tag](https://github.com/Jeff-Kazzee/agentic-os/tree/v0.1.0).

## License

MIT. See [LICENSE](LICENSE).
