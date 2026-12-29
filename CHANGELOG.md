# Changelog

All notable changes to `@maplebytes/dsh-mobile-ui` are documented here. Versions before 0.7.3 were private pre-release builds and are not published npm releases.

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
