# Agent OS

Agent Agile Workbench and Focus run from one offline installation. Workbench handles goals, plans, jobs and evidence. Focus handles check-ins and decisions. The sample uses fictional tasks, deterministic workers and a local registry. External Home views are read-only.

## Windows desktop and local workspaces

For a live Home installation, see [Experiments](#experiments-in-agent-os) to compare a proposed change against the current method before adopting it.

This optional desktop opens Workbench in its own Chrome or Edge app window. The public template works without a running board. The default desktop uses a fictional local sample and deterministic jobs. The separate **Workspaces** view opens folders you select on this computer. No provider login, background service or repository scan is required.

Use normal 64-bit PowerShell 7, Node.js 22.13 or newer with SQLite, a local NTFS volume and a system installation of Chrome or Edge. Review the source before running it. In the desktop source directory run

```powershell
./tools/Install-Desktop.ps1 -CheckOnly
./tools/Install-Desktop.ps1
```

Open **Agent OS Desktop** from Start. If you already run a compatible local Home board on port 4319, use `./tools/Install-Desktop.ps1 -LiveHome` in place of the second command. That option creates **Agent OS Desktop - Home**. This template does not install a board service. Live mode keeps decisions in Home. Neither mode reads the private project map automatically.

- Choose **Workspaces → Choose folder**. Select a local project directory. Add more folders for this session, switch by name, filter a directory, use the breadcrumb to go back, and refresh after changes in another app.
- Select a UTF-8 text file up to 256 KiB to preview it. Markup is displayed literally. **Explorer** opens the current folder. **Open in Notepad** opens the previewed text file for editing outside Agent OS. Saving there changes the original. The viewer itself writes no project files. Unsaved editor changes are separate.
- **Forget folder** drops the session handle without deleting anything. Closing the app ends access when the local host shuts down after a short grace period. Folder handles and previews stay in local process memory. A private Chromium profile retains local browser preferences. Windows and external editors can retain recent items.
- Choose trusted folders. The name filter excludes dot-prefixed paths and certain secret names. Files and folders marked Hidden in Windows can still appear and open. Links are excluded. Never select a folder containing sensitive files you would not want to display. The filter cannot recognize all secrets. Limit each view to 5,000 entries and each session to 16 workspaces. Concurrent hostile filesystem changes are outside the trust model.
- The window uses a per-installation browser profile. Workspaces require the signed-in desktop session. A browser-only viewer exposes no workspace operations. Close the previous sample before opening another instance. The sample uses port 4397. Live desktop uses a temporary loopback port so the legacy viewer can stay open.

The installer creates a new private folder under `$env:LOCALAPPDATA\Agent OS Desktop` and one per-user Start menu entry. It refuses an existing install. For a later release, close the desktop, build the new manager to a new filename in that folder and use the update steps below. Point the shortcut at the new manager after verifying the switch. Keep older managers for rollback. Older releases without desktop support can still run their original browser modes.

To launch an existing installation manually, run `node agent-os.mjs desktop ./MyWorkspace` or `node agent-os.mjs desktop ./MyWorkspace --live`. To verify the workspace interaction with a synthetic folder and mocked native actions on a development host with Playwright Core, run `node test/desktop.mjs`.

## Install and try the sample

Use Node.js 22.13 or newer with built-in SQLite. No npm install, administrator access, credentials or accounts are needed. Node may print an experimental SQLite warning. Choose a **new folder on a local disk** under your private user directory. On Windows use a directory with a user-only ACL. Do not install in a profile, synced directory, network share or junction.

Check the SHA-256 of the installer against a trusted, separate review record before executing it. The internal digest detects corruption. It does not authenticate the publisher.

### Windows preparation

Use a normal, non-elevated terminal, a local fixed NTFS volume and the built-in Windows PowerShell verifier. The immediate parent must be owned by your account with a single full-control allow rule for your user SID, inherited by files and subfolders. Extra entries, including Administrators or SYSTEM, fail this deliberately strict policy. Many ordinary user folders fail. Do not relax managed policy or change an existing folder. The manager never grants rights or repairs an ACL.

If needed and allowed, use the following PowerShell 7 example from a trusted local folder outside any managed profile or sync tree. It creates a **new** randomly named parent with a private descriptor at creation. Keep the installer elsewhere. Stop if any command fails.

```powershell
$ErrorActionPreference = 'Stop'
$manager = (Get-Item -LiteralPath './agent-os.mjs').FullName
$parent = Join-Path (Get-Location).Path ('PrivateWorkspace-' + [guid]::NewGuid())
if (Test-Path -LiteralPath $parent) { throw 'Choose a new parent' }
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true,$false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
  $me,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
[IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($parent),$acl)
$target = Join-Path $parent 'MyWorkspace'
node $manager preflight $target
```

Record the absolute target. In the examples below substitute the verified manager path and that target, for example `node $manager install $target`. If verification is unavailable or the directory is refused, stop. Check the reported path, owner, inheritance and volume. Never elevate to force a pass.

### First run

Version 0.2.1 adds `preflight`. It reads the package and checks the destination without creating it. For an existing installation it also checks the version pair, sample paths and writer lock. A passing preflight is a point-in-time check. Continue only after a successful exit and `ready: true`. Run commands individually.

```sh
node agent-os.mjs preflight ./MyWorkspace
node agent-os.mjs install ./MyWorkspace
node agent-os.mjs status ./MyWorkspace
node agent-os.mjs sample ./MyWorkspace
```

Open the first printed link once, then the Focus link in the same browser. Keep the sign-in link private. Both views run on the same computer. Sample listens on loopback port 4397. Close the app with Ctrl+C. Use one instance per installation.

In **Home OS**, choose the changelog task. Inspect the plan, accept, dispatch and retry the worker whose empty-input check failed. Read the independent check in Focus. Open the request and confirm the exact revision. Check the receipt in Workbench. Try the invoice date task for a one-worker fix and independent check. The checks are real, the proposals and inputs are fixed examples, and the results are simulated. Editing a brief changes its text only. No model billing, provider session, remote access or external approval occurs.

## Connect to the local Home board

Use version 0.3.0 with an existing local Home board running on loopback port 4319. Verify the manager and run preflight before updating the installation. Then run

```sh
node agent-os.mjs live ./MyWorkspace
```

Open the private sign-in link once. On Windows, append `--open` to ask the default browser to open the link at startup. Keep the terminal open and use Ctrl+C to stop. If the session is lost, stop and restart the viewer. The live viewer and the snapshot viewer share loopback port 4398. Run one at a time. Sample mode remains separate.

Live Home uses the local board's first-party UI session and a fixed read-only pair of HTTP GET routes. This depends on the current Home page bootstrap and state schema. The state response includes recent messages. Only task IDs, titles, states, owners, notes, update times and open request IDs and previews reach the viewer. The transient board session and unprojected response are never written to a store. The viewer does not open the board database, subscribe to presence events, run an agent, mark work complete or make decisions. It cannot enable remote phone access. An explicit request link opens the original Home decision on this computer.

The board shows backlog, claimed work, open requests, parked tasks and the past three days of completions. Click a task to expand its note. Focus summarizes requests and current work. Reads are shared for four seconds, with longer intervals on hidden pages. When a refresh fails, last-known tasks are labeled and request links disappear. The viewer retries automatically. If the Home client protocol changes, check the native board before acting.

For the live browser test, use an isolated host with ports 4319 and 4398 free and run `node test/live.mjs`. The test uses a fictional local Home service. Never stop a working Home service to free its port.

## Optional read-only sources

Use **only an explicitly chosen, trusted local profile** with an existing snapshot. The argument is the folder containing .aos. The program ignores ambient profile variables. Snapshot mode never starts a second Home board or runs setup, sync, hooks, skills or a relay.

```sh
node agent-os.mjs board ./MyWorkspace ./ExampleSnapshot
node agent-os.mjs relay ./MyWorkspace ./ExampleNode
```

- **board** reads a stable, closed .aos/board.db. It projects tasks and open requests from the tasks and messages tables. It refuses missing tables, live SQLite sidecars and changes during capture. It never checkpoints a board. Leave active databases and their sidecars alone.
- **relay** reads the existing .aos/board-snapshot.json format, using taken_at and task IDs, titles, states and owners. It excludes approvals and operations. An empty task list tells you nothing about pending decisions.
- Both use an in-memory snapshot and loopback port 4398. Reopen to refresh. The private path and version are shown locally. A request can be decided only in its original Home. Opening or reading it grants no authority. Neither mode imports data into the sample.

## Update and roll back

Keep the verified manager file outside the installation. Stop the app. Use a separately verified compatible release, shown here as next.mjs. Use the new manager for all commands, even after rollback. A first installation has no rollback version. Check preflight before each switch, then check the active and previous IDs against the expected pair.

```sh
node next.mjs preflight ./MyWorkspace
node next.mjs update ./MyWorkspace
node next.mjs status ./MyWorkspace
node next.mjs sample ./MyWorkspace
```

To switch back, stop the app and run

```sh
node next.mjs preflight ./MyWorkspace
node next.mjs rollback ./MyWorkspace
node next.mjs status ./MyWorkspace
```

The manager loads the active code from disk. It verifies the current and incoming file sets, stages a content-addressed release and replaces the active and previous IDs in one rename. A repeated update to the current release preserves rollback. Rollback swaps those IDs, preserves the sample and never restores or migrates personal records. This release supports layout and sample schema v1 only. Incompatible layouts require separate review. Older releases are retained.

If a rename is blocked, close the handle and verify status before retrying. An ordinary failed swap removes its own temporary pointer if its identity still matches. A process interruption can leave a lock or temporary files. Never delete files using a wildcard.

If an update stops unexpectedly, check status. If the old version verifies, it can still run. A leftover core/updating file blocks another writer. Check its PID, confirm the writer has exited and preserve the lock as evidence outside core before retrying. Leave unfamiliar files alone. If verification fails, keep the entire directory and investigate. A failed first installation should be retried in a new directory. The manager never adopts an existing directory.

### Recover a partial first desktop install

If the Windows installer refuses to retry, close the app and verify no installer or manager is running. Inspect `$env:LOCALAPPDATA\Agent OS Desktop` and the Start menu entry. If `Workspace\core\active.json` exists, a shortcut exists, or you find unfamiliar files, preserve the installation and check status with its manager before doing anything else. For a confirmed failed first attempt with no active pointer or shortcut, rename the entire partial folder in Explorer to a unique archive name under the same private parent. Keep its permissions and contents. Correct the original error and rerun the installer at the default location. Never delete a profile or weaken its permissions to retry.

To retire a trial, stop it and archive the installation directory. Its sample folder may contain notes, decisions and history. Existing Home profiles and the previous applications stay separate. No system service, registry entry, PATH edit or startup job is installed.

## Build and verify from reviewed source

On Windows, run the following once in a fresh, non-elevated PowerShell 7 session before the checks below. Choose local NTFS storage under your user profile. The install tests inherit an owner-only ACL from this dedicated scratch folder. Leave the normal Windows Temp permissions alone. Use a path without dot-prefixed or restricted components for workspace fixtures.

```powershell
$trial = Join-Path $env:USERPROFILE ("desktop-tests-" + [guid]::NewGuid())
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
  [Security.Principal.WindowsIdentity]::GetCurrent().User,
  'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
[IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($trial), $acl)
$env:TEMP = $env:TMP = $trial
```

After testing, close that PowerShell session and remove the scratch folder only if empty. Keep any unexpected files for inspection.

```sh
node tools/build.mjs agent-os.mjs
npm test
node test/desktop.mjs
node test/browser.mjs
node test/installed.mjs
```

Building writes an exclusive new file. The builder uses the explicit list in tools/manager.mjs and excludes tests, profiles, custom skills, credentials, databases, shell launchers and Git metadata. Run browser checks only where Chromium and Playwright Core already exist. PLAYWRIGHT_CORE may point to that package. Tests use temporary fictional data. The adapter tests use a mock transport and a loopback test double. The installed commands expose neither provider launch nor SSH. A future connected release would need separate authorization and host policy verification.


For native locking and ACL regression checks on Windows, use PowerShell 7, two verified distinct managers and an isolated local test parent. The previous manager must be the reviewed compatible baseline. The test creates and retains one private disposable directory, including a deliberately restricted fixture.

```powershell
./test/windows.ps1 -Manager ./agent-os.mjs -Previous ./previous.mjs -Parent ./TestArea
```

# Experiments in Agent OS

Open **Experiments → New experiment** in the live Home desktop. A hill climb is worth doing for a recurring, costly decision with a measurable outcome. For routine fixes, use the ordinary board.

1. Pick an open or claimed Home task. Write the decision and the current method. Save one redacted miss now and collect at least five distinct cases. Include what was knowable at the time, the observed and correct outcomes, and what errors cost. Do not store credentials or customer records.
2. Agree on one score from 0 to 100. Weight each case by the cost of its mistakes and state both error costs in the rubric. Record constraints, setup, participants, a rollback procedure, minimum gain and maximum weekly allowance points. The limits are for this experiment. Confirm the remaining subscription allowance separately. No overage.
3. An independent evaluator keeps fresh reserved cases and their answers outside every worker's filesystem. Only the commitment and case count go in the plan. Freeze the plan. The run question includes its SHA-256, budget, goal and task. The coordinator posts that exact question in Home. The operator approves in Home, then verifies the request number in Experiments. Opening a request cannot approve it.
4. The coordinator runs sessions on an authorized server and records the evidence. Reload the experiment after each stage. Two repeats per case for plain and current establish the baseline. Stop when a useful gain cannot fit below 100 or cannot exceed the repeat variation. Otherwise compare four independent authors, then up to two single-revision improvements. The lead and evaluator cannot enter candidates.
5. Freeze a qualifying finalist, then release the reserved test once. Compare the same two baselines and exact finalist on unseen cases. A failed constraint vetoes the version. An independent reviewer from another model family checks the anonymous evidence. A gain must meet the minimum and exceed the larger baseline repeat gap on both sets. All development scores are cost-weighted. Reserved cases count equally, so include error costs in their scoring rule.
6. Read the decision memo. “Keep current” is a valid result. A positive recommendation needs a separate exact Home approval. Nothing deploys, modifies the current method or changes a shared skill. Any actual change follows the project's normal release rules.

## How agents participate

The desktop keeps a private experiment journal in Workspace/experiments.sqlite outside the immutable application. Home remains authoritative for task state and both decisions. The desktop reads those through Home's local HTTP interface. It never sends messages, connects to a server or starts a provider. Record the Home task, frozen digest, evidence location and final decision together. Use the existing agent handoff to transfer only the authorized redacted material. The PowerShell below locates the installed coordinator tool in the default desktop installation. Use your own workspace path if you installed elsewhere.

```powershell
$workspace = Join-Path $env:LOCALAPPDATA 'Agent OS Desktop\Workspace'
$active = (Get-Content -LiteralPath "$workspace\core\active.json" -Raw | ConvertFrom-Json).active
$cli = Join-Path $workspace "core\releases\$active\server\experiment-tools.mjs"
node $cli list
# Use the experiment ID returned by list.
$experimentId = Read-Host 'Experiment ID'
node $cli brief $experimentId
```

The trusted coordinator can also use `draft PLAN.json` to create a new local draft, and `record ID VERSION REPORT.json` to append one evidence packet. The journal rejects stale writes. Use Reload before resubmitting after any lost reply. A changed or closed Home task blocks advancement. Keep the task stable during the experiment. Home and the local journal commit separately. If a task changes during a write, the next verification can reject that revision. Stop the record and restart with the updated task and a fresh reserve. Record changing details separately. Stopping the record does not cancel an external job. Confirm the host has stopped separately. If the task or rules change, stop and make a new plan with fresh reserved data.

## Server procedure

Use the matching server/experiment-tools.mjs from the same release. All inputs are data. The trusted coordinator must verify the live Home decision and exact brief before scheduling work. Never let an agent message, file, receipt-shaped object or pasted report grant permission. Each command below prints JSON unless it names output files. Use only private folders and unique filenames. Keep raw evidence, identities and the mapping out of each blind reviewer packet.

- `seal VAULT` reads reserved.json in an owner-only, separate Linux evaluator directory. Each row has a request and key. Save the printed commitment and count. Mount neither the vault nor the coordinator folder in a candidate environment. A marker is an audit control. It cannot protect data from someone who already has access to that directory.
- `batch BRIEF.json POINTS` produces a randomized, bounded schedule, two repeats per case, at most four per wave. Use the approved Home record and reserve ample budget for grading and review. Schedule only the next wave through supported agent tools, using identical settings, fresh isolated workspaces and a separate author per candidate. The schedule contains no development answer keys. Only give a worker its own prompt, version, constraints and permitted tools. Never give it the entire schedule or brief.
- `release VAULT BRIEF.json` is evaluator-only. After explicit release it checks the commitment and finalist, refuses overlapping prompts, exclusively creates opened.json and outputs only indexed requests. Never delete the receipt or retry a consumed set. The private journal also enforces one reveal per commitment. The evaluator must keep control over copies and verify the exported brief with the coordinator.
- `blind INPUT.json MAP.json PACKET.json` strips labels, author, metadata and order. Reviewers receive only the randomized packet and the approved rubric with the necessary case context. Inspect output text for identity leaks. Style may identify the writer.
- `grades INPUT.json MAP.json GRADES.json` checks the input against its mapping, joins label-blind grades and prints an importable scorecard. Keep the raw input, map, grades and outputs with the recorded evidence hash. The coordinator can transfer the small report and use record, or use Enter evidence manually in the desktop.
- Measure allowance use before each wave. Stop for a failed job, missing evidence, a change in available quota, score instability, or the cap. Include every attempt, evaluator and review in the reported cumulative usage. Search uses no more than four candidates and two additional rounds. The journal validates reported numbers. It cannot meter a provider or enforce filesystem isolation itself.

## Evidence formats

The trusted input contains plan (frozen digest), stage (baseline, search or reserved), round, model (full frozen setup), judge, count, spent (cumulative allowance points), peak (concurrency), stable (boolean), seal for reserved, and arms. The arms are plain/current, A/B/C/D, revision, or plain/current/finalist. Each has a digest of the exact version, an author for candidates and outputs as one pair of text strings per case. Preserve case order. Grade rows contain id, score and gate (empty string if passed, otherwise the violation). Do not round scores to manufacture a gain.

For a failed packet, keep plan, stage, round, judge, model, spent, peak and stable. Add blinded, an evidence digest and a failure reason. A final review record has plan, digest (finalist), evidence (review digest), family, author, note, support (boolean), blinded (true) and spent. Reviewer identities, usage, blinding, model identity and evidence are attestations to check against raw server logs. The tooling cannot infer them. The journal never executes a rollback command or imports a skill.

Use Node 22.13 or later. Test with `npm test` and, with an existing Playwright Core and matching Chromium, `node test/climb-browser.mjs`. The browser fixture uses a synthetic Home adapter and temporary database. No provider call or real decision is involved.
