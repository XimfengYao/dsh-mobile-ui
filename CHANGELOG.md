# Changelog

All notable changes to `@maplebytes/dsh-mobile-ui` are documented here. Versions before 0.7.3 were private pre-release builds and are not published npm releases.

## [0.7.5] - 2026-12-31

### Composer voice placement and PC-style stop/send control

- Moved the conditional mobile voice button from beside Optimize to the right-hand action group, immediately before the primary Send/Stop button. It shares the same right alignment and keeps only the normal compact toolbar gap beside Send; on a 390 px viewport the running toolbar leaves a visibly larger gap after Optimize.
- Replaced the separate running-only stop button with one rightmost primary control. While a turn is running, that slot renders the stop-square icon instead of the Send arrow; clicking it cancels the active run. When the run ends it morphs back to the Send arrow. No visible "终止"/"停止" text button is rendered, and the legacy `.stop-btn` style/control is removed.
- Enter in the message box remains the keyboard send action (Shift+Enter newline, IME composition ignored). After a run ends, typing and pressing Enter sends immediately; while a run is active the existing Enter-based queue/steer behavior remains available. Accepted sends transition the primary slot back to Stop.
- Added pure composer-action tests and a real Edge production-bundle E2E for geometry, icon-only running state, cancel request, return to Send, and Enter submission after completion.

## [0.7.4] - 2026-12-30

### Mobile voice input with automatic prompt refinement

- The composer conditionally shows a microphone only when DSH on the paired computer has its optional voice-input services (`speechController` / `speechToText`) enabled. With the PC feature off, the mobile PWA adds no microphone entry and no independent speech provider.
- Tapping the microphone requests browser permission and records locally; no speech is streamed while recording. Stopping captures the microphone audio, decodes and resamples it on the phone, and uploads one canonical 16 kHz mono PCM16 WAV only when recognition starts. DSH records no audio as a Session event; this plugin does not persist recordings.
- Transcription reuses the PC's selected DSH provider and language. Cloud and local availability, credentials, quotas and billing therefore follow the existing DSH voice-input configuration instead of a separate mobile key. Failure codes are translated into clear inline guidance.
- Recognized text is appended to the live draft without discarding typed context. Once recognition finishes, the plugin automatically invokes the existing prompt editor with the current conversation model and replaces only the input box with the organized result. Undo restores the raw recognized draft; an empty transcript, model/optimizer failure, cancellation or a later manual edit never discards recognized words.
- Recording UI shows permission/record/transcribe states, elapsed time, a stop-and-recognize action, cancel while transcribing, and dismissible microphone or recognition errors. Send and manual optimization are disabled while audio capture or transcription is active.
- Added unit coverage for Host capability gating, readiness phases, WAV encoding, draft joining and localized error mapping, plus a real-browser fake-microphone flow covering disabled PC voice, recording, automatic optimization, undo, existing-draft preservation, optimizer fallback, empty recognition and denied permission.
- Added DeepSeek's MIT notice to [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the adapted WAV capture/resampling approach.
- READMEs now show the eight-image screenshot gallery (the already-published v0.7.3 npm tarball remains immutable) and disclose voice audio/model-processing data flows in [PRIVACY.md](PRIVACY.md).

## [0.7.3] - 2026-12-29

### First public open-source release candidate — MIT

- Renamed the project and package to `@maplebytes/dsh-mobile-ui`; updated plugin identifiers, admin/PWA branding and contact email `987846224@qq.com`.
- Replaced the prompt editor's instruction template and side-call implementation with an original clean rewrite. The template now treats the draft as quoted JSON data, preserves user intent and facts, and forbids inventing requirements. No previous upstream template is distributed.
- Added complete MIT copyright notice, consolidated third-party license notices for 37 runtime npm packages and credited upstream projects, and release provenance documentation.
- Added privacy, security, contribution-quality README files and release metadata; excluded internal roadmap/research notes and stale builds from release artifacts.
- Builds now start from an empty `dist/` and fail release checks on prohibited provenance, stale bundles, missing notices or wrong package identity.
- Moved default storage to `$DSH_HOME/storages/dsh-mobile-ui/` with a one-time safe migration from the private v0.7.2 directory to preserve paired devices; added `DSH_MOBILE_UI_DATA_DIR` while keeping the legacy environment variable supported.
- Upgraded PDF.js from 5.7.284 to patched 6.5.438 in response to GHSA-hq66-cqwq-w95j; `npm audit` now reports zero known vulnerabilities. Build/runtime requirement is Node.js 22.13 or newer to match this toolchain.

### Included features from private v0.7.x builds

- Mobile-first flat transcript with full-width assistant content and unified foldable process groups that settle to `已完成`.
- Home workspace ellipsis menu: new conversation, read-only files, rename, remove registration.
- Computer directory picker to register a new DSH workspace from any accessible folder.
- Clickable conversation links, bottom-sheet previews and fixed sheet headers.
- Composer auto-grow after optimizer replacement/undo and soft-keyboard viewport changes.
- Updated offline Cloudflare tutorial to the current `Networking → Tunnels → Create Tunnel` flow while noting the older menu path.

### DSH compatibility

- Widened `engines.dsh` to `>=0.2.0-rc.1` (previously `<0.4.0-0` starting at `0.3.0-rc.2`).
- Added DSH 0.2.x compatibility fallbacks: model catalog via `sessionController.modelCatalog()`, and `{sessionId, workspaceRoot}` scope construction for legacy `workspaceFiles` reads. Workspace management, session operations and prompt submission were exercised on a real isolated DSH `0.2.0-rc.1`; `0.3.0-rc.2` remains verified. Details and limits are in `docs/COMPATIBILITY.md`.

## Earlier private versions

Private builds 0.1.x–0.7.2 were used for development/testing only and are not part of the public release history or npm distribution.
