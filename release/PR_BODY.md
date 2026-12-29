# Add `@maplebytes/dsh-mobile-ui` to the DSH plugin directory

## Plugin

- **Brand and npm package:** `@maplebytes/dsh-mobile-ui`
- **Repository:** https://github.com/XimfengYao/dsh-mobile-ui
- **First public version:** `0.7.3`
- **License:** MIT
- **Category:** `remote` (Remote & Mobile)
- **Maintainer contact:** 987846224@qq.com

## What it does

Self-hosted mobile PWA for DeepSeek Harness with single-use pairing, live conversations, workspace management, read-only artifact previews, an optional prompt editor, and optional access over the operator's own Cloudflare Named Tunnel. The Host binds loopback only and does not bundle or launch `cloudflared`.

## Declared bundle and release checks

- `package.json` declares `dsh.bundle.patch: "./cordis.patch.yml"` and the matching DSH client entry.
- Declared host range is `engines.dsh: ">=0.2.0-rc.1"`; packaged v0.7.3 was exercised on real DSH `0.2.0-rc.1` and `0.3.0-rc.2`. Legacy model-catalog and workspace-file API fallbacks are documented in `docs/COMPATIBILITY.md`.
- Package identity uses the `@maplebytes/dsh-mobile-ui` scope/name; Cordis row ID is `maplebytes-dsh-mobile-ui` and resolves `@maplebytes/dsh-mobile-ui`.
- `npm pack --dry-run` contains the built `dist/`, `cordis.patch.yml`, README (English and Chinese), MIT `LICENSE`, `THIRD_PARTY_NOTICES.md`, privacy/security policy and eight sanitized demo screenshots (dshmarket displays up to six, ordered with the strongest views first).
- Published `@maplebytes/dsh-mobile-ui@0.7.3`; registry `latest=0.7.3`, tarball SHA-1 matches the audited local artifact, and both npmjs and npmmirror serve the real 218-file tarball. Install from npm was verified in a fresh isolated DSH profile.
- 63/63 tests, TypeScript check, clean build, 394 release assertions, and runtime health check passed. The PWA's real PDF.js 6.5.438 preview rendered a test PDF canvas; no known audit vulnerabilities remain.
- No `install`/`postinstall` or other consumer-install lifecycle scripts; no author telemetry or external relay. Runtime dependencies are permissive and fully attributed. Network exposure is opt-in through the operator's own tunnel.
- GitHub topic `dsh-plugin` is set on the repository.
- All eight `screenshots.json` paths and the GitHub-hosted 180×180 PNG icon are GitHub-hosted PNGs; screenshots are generated from fictional mock fixtures.

## Submission file

Only this file is added to the plugin directory PR:

`data/plugins/XimfengYao__dsh-mobile-ui.yml`

Its content is kept in this repository at `release/awesome-dsh-plugin/XimfengYao__dsh-mobile-ui.yml`.

## Notes for reviewers

The plugin is a community project, not affiliated with or endorsed by DeepSeek or Cloudflare. It is loopback-only by default. Remote access is opt-in through the operator's own Named Tunnel. Security and privacy boundaries, including device metadata storage and the non-E2E TLS boundary at Cloudflare, are documented in `SECURITY.md` and `PRIVACY.md`.

This is an independent MIT implementation, not a repackaging of another plugin. Existing remote-access entries such as `WNLUO/dsh-mobile-plugin` cover a broader relay/headless AI-HUB workflow. This project focuses on a lightweight standalone React PWA for users who already operate their own Named Tunnel: no relay service or bundled connector, a flat full-width transcript with unified collapsible completed process groups, workspace management, sanitized artifact previews and an original prompt editor. If maintainers consider the overlap too close for the curated directory, that decision is respected; the repository remains independently installable from npm.
