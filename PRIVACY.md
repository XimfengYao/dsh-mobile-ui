# Privacy and Data Handling / 隐私与数据处理

Last updated: 2026-12-31 · Applies to `@maplebytes/dsh-mobile-ui` v0.7.5 · Contact: [987846224@qq.com](mailto:987846224@qq.com)

This document describes the open-source software as shipped. The person or organization installing it on a server or computer decides why and how it is used and may have additional legal obligations (for example under employment, privacy or data-protection law).

## 1. No developer-operated service or telemetry

The project authors do not operate a cloud backend, relay, analytics service, advertising network or crash-reporting service for this plugin. The software contains no author telemetry. It does not send your conversations, drafts, files, device identifiers or usage statistics to the authors.

The software is self-hosted on your computer. Data leaves that computer only through services you configure, such as your own Cloudflare tunnel or the model providers already configured in DeepSeek Harness (DSH).

## 2. Data processed by feature

| Feature | Data | Purpose / destination |
|---|---|---|
| Pairing and device management | Generated ticket, device ID/name, credential hash, optional platform/user-agent, timestamps | Authenticate a phone you pair; stored locally in `auth.json` |
| Conversations | Session titles, prompts, assistant responses, reasoning/tool events, approvals, queue/state, model selection | Display and control your existing DSH sessions through the local Host API and live stream |
| Workspace and files | Workspace names/paths, directory listings, selected text/image artifacts, downloaded files | Show workspaces and read-only previews you request; workspace actions are sent to DSH |
| Prompt editor | Current draft text, selected model route, model output and optional token usage | One auxiliary call through DSH's configured model interface; the edited draft replaces only the input box and is not sent as a chat message or deliberately saved to session history |
| Voice input (opt-in; only when PC DSH exposes voice services) | Microphone audio captured after the user taps the mic, plus the final recognized text | Audio is captured on the phone and uploaded to the paired computer only when recording is stopped, over the same local/HTTPS connection as chat. The Host passes it in memory to the transcription provider already selected in DSH. A host-local provider processes it on the computer; a cloud provider sends it to the operator's configured speech provider and may bill for audio duration. The plugin does not deliberately store recordings on the phone or computer. Recognized text is appended to the draft; automatically invoking the prompt editor then sends that draft to the current chat model as described above. No chat message is sent by either step. |
| Remote access | Traffic through the public HTTPS hostname | Terminated by your tunnel provider, then forwarded to the loopback listener on your computer |

Conversation and workspace content is read from DSH on demand. The plugin's own storage does not create a separate copy of your chat database or workspace files.

## 3. Data stored on the computer

Default directory: `$DSH_HOME/storages/dsh-mobile-ui/` (or `~/.dsh/storages/dsh-mobile-ui/` when `DSH_HOME` is not set). Override with `DSH_MOBILE_UI_DATA_DIR`; the earlier `DSH_MOBILE_WEB_DATA_DIR` is also recognized. On first start after upgrading from the private v0.7.2 build, if the new directory is absent and the previous private data directory exists, the plugin moves it to the new name in one step so paired devices remain authenticated. If the move fails because a file is locked, it keeps using the existing directory rather than discarding data.

### `config.json`

Contains plugin settings: enabled state, loopback port, configured public HTTPS origin, ticket lifetime and any stored allowlist value. It does not contain model API keys or Cloudflare tunnel tokens.

### `auth.json`

Contains:

- a pending pairing ticket's random identifier/hash and creation/expiry times;
- for each paired device: random device ID, user-entered or inferred device name, one-way credential hash, created/last-seen/last-cookie-refresh timestamps, optional platform and raw `User-Agent` sent by the pairing browser, the pairing-ticket ID that created it, and its scopes.

The raw device credential is not stored in this file; it is returned to the phone as an HttpOnly cookie, which the browser sends with later requests. A paired device credential has no fixed expiry and remains until you revoke it or delete the stored data. File writes request owner-only permissions (`0600` where supported by the operating system). This is not encryption at rest; protect your computer account and disk.

Conversation history, project files and uploaded files remain in DSH's own storage or your filesystem under DSH's policies, not in this plugin's data directory.

### Deletion and retention

- Revoke one phone or all phones in the admin console to invalidate their cookies immediately and remove device records from `auth.json`.
- To remove local plugin data, stop DSH and delete the configured data directory. Uninstalling a plugin may leave its data directory behind; removal of that directory is a separate manual step.
- Clearing browser site data removes the phone's stored cookie/session preferences and may require pairing again.
- Backups or filesystem snapshots of your computer may retain deleted data according to your own backup policy.

## 4. Data stored in the phone browser

- An HttpOnly, SameSite=Strict device cookie (Secure when served over HTTPS) for authentication.
- `sessionStorage`: active session ID and expanded workspace-group preferences for the current browsing session.
- `localStorage`: light/dark theme preference.
- The service worker caches static application-shell files; it does not intentionally cache API responses, conversations or artifacts. Standard browser and proxy caches may still retain files according to their own settings.
- Microphone permission is requested only when you tap the voice icon. While recording, the live audio stream and encoded recording are held transiently in browser memory. They are not written to localStorage, sessionStorage or the service worker cache. Stopping uploads one WAV for recognition; cancelling or closing the page releases the microphone and discards the unsent/unprocessed capture. Recognized text exists only in the composer draft (and any model draft-processing/diagnostics undertaken by DSH) until you edit, send or clear it.

## 5. Third parties you may choose

- **Cloudflare:** a user-provided Named Tunnel forwards HTTPS traffic to the local HTTP listener. Cloudflare terminates TLS and can process content, connection metadata and account data under your agreement with Cloudflare. This is not end-to-end encryption with respect to Cloudflare. The plugin neither bundles `cloudflared` nor sends a Cloudflare API token to its own storage.
- **Model providers:** normal chats and the optional prompt editor use the model configured in DSH. The editor sends your draft to that provider even though it does not send a chat message; the provider's data-retention terms and model charges apply.
- **Speech recognition providers:** voice input does not call the plugin author or a hard-coded speech vendor. It uses whichever provider is selected in DSH's voice-input settings. A provider marked `host-local` stays on your DSH computer; a `cloud` provider (for example DeepSeek speech recognition when configured) receives audio and is governed by its own terms and usage-based charges. The plugin stores no speech-provider credentials. Because the phone uploads through your configured HTTPS tunnel, a remote recording also traverses Cloudflare like other mobile traffic; without a tunnel it stays on the local link.
- **DSH and linked artifacts:** DSH itself, installed tools and any files/links you choose to open are governed by their own policies. The plugin does not control those third parties.

The project claims no affiliation or endorsement by DeepSeek or Cloudflare.

## 6. Security, international use and children

The plugin is a remote-access tool intended for capable users managing their own DSH installation. Do not publish it as a service for incidental third-party personal data without performing the legal assessments applicable to you (for example necessity, notice, consent/other lawful basis, cross-border transfer, retention and data-subject requests). It is not directed to children.

## 7. Changes and contact

Material changes to data flows will be documented in `CHANGELOG.md` and this file. Questions or requests about this open-source project's documentation can be sent to **987846224@qq.com**. For your own DSH data or Cloudflare account, contact the operator of that installation or service.
