# Matrix Live Status for Codex · V1

**Standalone, local, read-only.** This branch adapts the idea of [Claude Live Status](https://github.com/kromminga15-prog/Claude-Live-Status), an MIT-licensed project by Cyberbot / kromminga15-prog. Original extension source, licenses, images, and Claude instructions remain intact. This Codex dashboard does not install or run the original Claude hooks.

## Quick start (Windows)

Install Node.js 18+ if it is not already available. No npm packages required.

- Double-click `Run-Matrix-Live-Status.cmd`: start a local server and open the browser.
- Double-click `Run-Matrix-Panel.cmd`: optional compact Chrome/Edge app window, using a disposable browser profile. If no compatible browser is found, open the regular browser. The window is **not always-on-top**. Actual native window integration with Codex is not implemented.
- Open `http://127.0.0.1:18766/`. The console remains running; Ctrl+C stops the server. Close the app window separately. The disposable profile is cleaned up when its browser process exits normally; a forced shutdown can leave the temporary folder.
- Alternative: `node codex-dashboard/server.cjs --port 18766` (no automatic browser opening). If needed, explicitly choose an authorized local sessions directory: `node codex-dashboard/server.cjs --sessions-dir "<path to sessions>"`. Default `$CODEX_HOME/sessions` or the Windows user's `.codex/sessions`.

## What the dashboard means

- Recent user/subagent sessions, project **folder basename**, explicitly supplied nickname/role and model; agents are grouped by local structural parent metadata. Missing names/roles are shown as unknown. Guardian-review/internal records excluded by known source type. No agent prompts, response text, commands, tool inputs/outputs, full paths, account identifiers, screenshots, or credential data are returned.
- Status is the **latest recorded turn**, not the whole project. `task_started` plus local activity within 3 minutes is labelled recent/active; open or incomplete stale records are unknown; `task_complete` means turn complete; `turn_aborted` interrupted; explicit recorded errors flagged. This is evidence from logs, not a live heartbeat. A failed tool alone does not mean the turn failed.
- Tool history shows typed structural outcomes (shell exit code, file change status, MCP status/error flag, etc.). Generic paired call/output is shown as returned, not proof of success. Outstanding calls only indicate no matching return in the observed tail. Plan counts if structural `update_plan` exists; no inferred steps, percentages, ETA, or pending approval. A recorded approval-request event is merely an indicator, not a validated live decision.
- Quota uses saved **per-session** `token_count.rate_limits` numeric windows, used/remaining percentage and reset when available. Snapshot age is visible; after 10 minutes it is labelled stale, and after a reset date the current quota is unknown. No API/account query, token scraping, forecast or invented values. `/status` in Codex is the authoritative place to check current availability.
- Up to 14 local calendar days; latest 200 dated rollout files inspected, at most 80 visible sessions; bounded 256 KiB header and 2 MiB tail per file. Tool counts and timeline represent observed tail, not all history. Partial lines are ignored until complete; unknown formats may be skipped. No polling of entire histories or other files. Cache avoids rereading unchanged logs. Web page refreshes every 5 seconds.
- Cloud-only Codex/ChatGPT Work/dot tasks are not guaranteed to be written to this computer; mirrored data may lag. No cloud session access, no built-in side panel, no auto hooks. Local JSONL is a best-effort compatibility adapter, not a guaranteed public API.

## Privacy and operation

Server listens only on 127.0.0.1; GET allowlist (`/`, `/style.css`, `/app.js`, `/api/state`), rejects foreign Host/origin/cross-site requests, no cache, no external assets, no telemetry. Collector reads only dated `rollout-*.jsonl` regular files under selected sessions source and returns sanitized structural data. Does not access `auth.json`, SQLite, global config, project files or history outside sessions. No local prompts or tool outputs exposed. Dashboard state is in process memory only; no data export or stored logs. Local processes/users with access to this Windows account can see the dashboard; it is not a multiuser authentication boundary. Do not expose this service to the Internet.

Official lifecycle hook documentation: https://developers.openai.com/codex/hooks . Hooks must be reviewed and trusted before use. This fork deliberately does not install, modify, or activate them. For a future opt-in hook integration, use documented `SessionStart`, `PreToolUse`, `PostToolUse`, `PermissionRequest`, `SubagentStart`, `SubagentStop`, `Stop`, `Interrupt` and `SessionEnd` only, with a separately reviewed data-minimizing adapter. Cloud orchestration has distinct managed MCP rules; local command hooks are not a universal solution. See `codex-dashboard/DESIGN.md`.

## Test

```
node --test codex-dashboard/collector.test.cjs
```

Optional actual browser QA (uses an existing locally installed Playwright and Chrome/Edge, not an app dependency):

```
# Set MATRIX_PLAYWRIGHT to your installed module path/name, MATRIX_CHROME to browser executable if needed.
node codex-dashboard/qa-browser.cjs
# Actual local metadata smoke test (aggregate-only; no screenshot or private names printed):
node codex-dashboard/qa-browser.cjs --actual
```

`MATRIX_SESSIONS_DIR` can specify the real authorized source for the actual test. `MATRIX_QA_SCREENSHOT` is optional and should always point to an untracked private location; no screenshots with real user data should be published. All tracked tests use invented metadata and temporary fixtures. Actual results should be recorded privately, not committed with user identification.

## License

MIT, see original [LICENSE](LICENSE) and [licenses](licenses). Upstream Claude implementation retained under its existing license; separate Codex adapter is in `codex-dashboard/`.
