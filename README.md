# @maplebytes/dsh-mobile-ui

[English](README.md) | [简体中文](README.zh.md)

A self-hosted mobile PWA for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Open your own DSH conversations from a phone, follow live answers and tool work, send prompts, answer approvals, preview workspace files and manage agent work while away from the desk.

**Version 0.7.4 · MIT License · Contact: [987846224@qq.com](mailto:987846224@qq.com)**

> Community project. Not affiliated with or endorsed by DeepSeek or Cloudflare.

## Screenshots

Fictional demo data; captures from the real mobile UI.

<table>
<tr>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/home.png" width="210" alt="Mobile home showing workspaces and sessions"><br><sub><b>Your workspaces, in your pocket</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/home-menu.png" width="210" alt="Workspace menu with new chat, files, rename and remove"><br><sub><b>Quick actions on every workspace</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/live-process.png" width="210" alt="Live reasoning and tool steps grouped under one running process"><br><sub><b>Follow thinking and tool calls live</b></sub></td>
</tr>
<tr>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/completed-process.png" width="210" alt="Full-width answer with the completed process folded into one row"><br><sub><b>Full-width answer, one tidy “已完成” row</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/prompt-editor.png" width="210" alt="Optimized prompt shown in full above the feedback bar"><br><sub><b>Refine a draft, with every line visible</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/directory-picker.png" width="210" alt="Computer folder picker with drives, breadcrumbs and absolute path"><br><sub><b>Pick any computer folder as a workspace</b></sub></td>
</tr>
<tr>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/new-workspace.png" width="210" alt="New conversation sheet after registering a workspace"><br><sub><b>Register and start chatting immediately</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/prompt-editor-undo.png" width="210" alt="Original draft restored in full after undo"><br><sub><b>Undo restores the original draft in full</b></sub></td>
</tr>
</table>

The same images are listed in [screenshots.json](screenshots.json) for the DSH plugin directory. They contain fictional demo workspaces and conversations, never real user data.

## Features

- **Pair once, stay paired** — single-use seven-day pairing tickets, hashed credentials at rest, device list and immediate revocation.
- **Live conversations** — DSH sessions, streaming responses, reasoning and tool steps, approvals, model switching, queue/steer and stop.
- **Full-width mobile transcript** — no assistant avatar gutter; consecutive tool/reasoning steps fold together and completed runs collapse to a single `已完成` row.
- **Workspace tools** — create a conversation in any registered workspace, register a new workspace from any accessible computer folder, rename/remove registrations, and browse read-only workspace files.
- **Artifact previews** — Markdown, syntax-highlighted code, images, sanitized HTML reports, PDF, CSV and read-only Office previews through DSH's existing preview capabilities.
- **Prompt editor** — an optional auxiliary model call rewrites the draft for clarity while preserving intent. It never sends or saves the draft; changes can be undone.
- **Voice on the go** — when DSH on your computer has the optional voice-input service enabled, the mobile composer shows a microphone. Dictation follows the PC's selected recognizer and language, appends the recognized text to your current draft, then automatically runs the prompt editor and places the result in the input box. Undo restores the raw recognized text; a failed or cancelled optimization leaves it in place for editing. If the PC service is off, get a clear setup hint instead of a hidden third-party recognizer. The microphone needs HTTPS (or localhost) and browser permission.
- **Self-hosted remote access** — the Host listens only on loopback. You may expose it through your own Cloudflare Named Tunnel and a custom HTTPS hostname; the plugin never downloads or launches `cloudflared`.

## Requirements

- Node.js 22.13 or newer.
- DeepSeek Harness `>=0.2.0-rc.1`. Packaged v0.7.3 core flows were exercised on DSH `0.2.0-rc.1` and `0.3.0-rc.2`; v0.7.4+ exposes voice only when the optional PC speech services exist. See [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) for the tested feature matrix and optional-service fallbacks.
- A modern mobile browser. Optional remote access needs your own domain and independently managed Cloudflare Named Tunnel.

## Install

Install from npm through DSH Plugin Manager, or with the DSH CLI:

```sh
dsh plugin --profile web add @maplebytes/dsh-mobile-ui@0.7.4
```

Replace `web` with your DSH profile name. `pnpm` may defer very recent npm releases by default; naming the exact version is recommended for a new release. Restart DSH if the plugin manager requests it, then enable **手机访问 / Mobile**.

For a local tarball produced by `npm pack`, pass its path to `dsh plugin --profile <name> add`.

## Connect your phone

1. Open `http://127.0.0.1:32188/admin` on the computer, or use the **手机访问** launcher in DSH.
2. Leave the public address empty for loopback-only testing. For remote access, point your own Cloudflare Named Tunnel Public Hostname to HTTP `127.0.0.1:32188`, then save its HTTPS origin (for example `https://dsh.example.com`) in the console.
3. Generate a pairing ticket and open its link or QR code on the phone. Treat the link like a temporary password.
4. The first redemption creates a long-lived device credential stored in an HttpOnly cookie. Revoke lost or unused phones from the admin console at any time.

The built-in offline tutorial reflects the current Cloudflare Dashboard path: left sidebar **Networking → Tunnels** → **Create Tunnel** (the older Zero Trust path is noted as a fallback). Cloudflare may change its UI and terms independently.

### Important security notes

- Never publish port `32188` directly, put Cloudflare tokens in the public URL field, or share a pairing link where untrusted people can read it.
- The tunnel terminates TLS at Cloudflare; this is **not end-to-end encryption** against Cloudflare. The developer of this plugin operates no relay and receives no telemetry, but your traffic still passes through services you choose.
- A paired phone can read conversations and workspace files and trigger actions your DSH permissions allow. Only pair devices you control.
- HTML previews are script-less sandboxed static previews; external interactive reports are intentionally not executed.

See [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md) before exposing an instance to an untrusted network.

## Configuration

Defaults are stored under `$DSH_HOME/storages/dsh-mobile-ui/`. On first start, if only the old private v0.7.2 directory exists, it is moved there in one step so paired devices survive the rebrand. Set `DSH_MOBILE_UI_DATA_DIR` to override the location; the legacy `DSH_MOBILE_WEB_DATA_DIR` is also recognized.

Plugin row configuration accepted in `cordis.patch.yml` or your DSH profile: `enabled`, `port` (1024–65535, default `32188`), `publicUrl` and `ticketTtlMs` (bounded 1 minute–30 days, default 7 days). The admin console exposes the common settings. No Cloudflare API token, model API key or developer credential is ever requested by this plugin.

## Privacy in one paragraph

@maplebytes/dsh-mobile-ui runs on your computer and does not send telemetry to its authors. Conversation, file and model data are processed locally by DSH and only sent where you configure DSH and your tunnel to send them. The plugin's own persistent files hold configuration and device metadata (name, hashed credential, timestamps, optional platform/user-agent string). Prompt optimization sends the draft to the current model through DSH and may incur normal model usage. Read [PRIVACY.md](PRIVACY.md) for purposes, storage locations, third parties and deletion steps.

## Development

```sh
npm ci --ignore-scripts
npm run verify        # typecheck, clean build, tests and release checks
npm run notices       # regenerate THIRD_PARTY_NOTICES.md after dependency changes
npm pack --dry-run    # inspect the publish tarball
```

Source layout:

- `src/host/` — DSH Host plugin, loopback HTTP/SSE gateway, authentication, workspace/file APIs.
- `src/mobile/` — standalone React PWA served with content-hashed assets and a network-first service worker.
- `src/client/` — desktop DSH sidebar launcher and admin tab integration.
- `src/contracts/` — shared transport types.
- `test/` — Node unit/integration fixtures; `docs/` contains DSH detail pages and sanitized images.

## License and attribution

Project code and original documentation are available under the [MIT License](LICENSE). Copyright (c) 2026 @maplebytes/dsh-mobile-ui. Third-party packages and credited upstream projects retain their own licenses; full texts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Release provenance is recorded in [docs/PROVENANCE.md](docs/PROVENANCE.md).

MIT grants permission to use the code, not to present a derivative as an official DeepSeek or Cloudflare product. Cloudflare and DeepSeek names are used only to describe compatibility or independently provided services.
