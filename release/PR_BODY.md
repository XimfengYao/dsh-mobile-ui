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
- `npm pack --dry-run` contains the built `dist/`, `cordis.patch.yml`, README (English and Chinese), MIT `LICENSE`, `THIRD_PARTY_NOTICES.md`, privacy/security policy and seven sanitized demo screenshots.
- Automated tests, TypeScript check, clean build, `release:check`, tarball install into an isolated DSH profile and runtime health check passed for 0.7.3.
- No install-time lifecycle scripts; runtime dependencies are permissive and attributed.
- GitHub topic `dsh-plugin` is set on the repository.

## Submission file

Only this file is added to the plugin directory PR:

`data/plugins/XimfengYao__dsh-mobile-ui.yml`

Its content is kept in this repository at `release/awesome-dsh-plugin/XimfengYao__dsh-mobile-ui.yml`.

## Notes for reviewers

The plugin is a community project, not affiliated with or endorsed by DeepSeek or Cloudflare. It is loopback-only by default. Remote access is opt-in through the operator's own Named Tunnel. Security and privacy boundaries, including device metadata storage and the non-E2E TLS boundary at Cloudflare, are documented in `SECURITY.md` and `PRIVACY.md`.
