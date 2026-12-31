# @maplebytes/dsh-mobile-ui v0.7.3 Release Checklist

Repository: https://github.com/XimfengYao/dsh-mobile-ui  
Package: `@maplebytes/dsh-mobile-ui@0.7.3`  
Contact: 987846224@qq.com  
License: MIT

## Local verified

- [x] v0.7.2 remained private; new public candidate is v0.7.3.
- [x] Public source pushed to `https://github.com/XimfengYao/dsh-mobile-ui` branch `main`; initial release commit `71db015e42532dece6d5c8f8009f9c8d7a64fa8f`.
- [x] Optimizer implementation and prompt text rewritten from scratch; old upstream template removed from source and built host.
- [x] MIT copyright holder and contact filled.
- [x] `THIRD_PARTY_NOTICES.md` generated with 37 runtime packages and credited upstream MIT notices.
- [x] Provenance record, README English/Chinese, privacy, security, changelog and DSH detail pages present.
- [x] Brand/name `@maplebytes/dsh-mobile-ui` used in package, Cordis client/host names, admin/PWA headings, README and submission material.
- [x] GitHub repository URL `XimfengYao/dsh-mobile-ui` and QQ contact email set in npm metadata.
- [x] `npm pack --dry-run` audited: 216 files, ~3.19 MB tarball, no private roadmap, tests, research, artifacts or stale hashed bundles.
- [x] Sanitized screenshots and GitHub-hosted raster icons generated from project assets/mock fixtures.
- [x] Clean isolated profile installed `maplebytes-dsh-mobile-ui-0.7.3.tgz`; service health reported `{"ok":true,"name":"@maplebytes/dsh-mobile-ui","version":"0.7.3"}`.
- [x] `npm run verify` / release check run locally.
- [x] GitHub Dependabot found GHSA-hq66-cqwq-w95j in PDF.js 5.7.284; upgraded to 6.5.438, regenerated notices and confirmed `npm audit` reports 0 vulnerabilities.
- [x] Final patched tarball reinstalled into a fresh isolated DSH profile: health returned `@maplebytes/dsh-mobile-ui` 0.7.3; worker served from dist; previewing the sample PDF rendered a 716×926 canvas with non-empty ink using PDF.js 6 (Markdown and sandboxed HTML previews also passed).
- [x] DSH compatibility widened to `>=0.2.0-rc.1`; legacy model-catalog (`sessionController.modelCatalog`) and workspace-file scope fallbacks added and unit-tested.
- [x] Packaged v0.7.3 installed on real isolated DSH `0.2.0-rc.1`: pairing, home/chat PWA, model picker, session create/rename, prompt accepted/cancel, workspace create/rename/delete, file list/read/raw and local link resolution verified. Optimizer reached the real host LLM route and returned the expected missing-provider-credential error in the clean profile. Details in `docs/COMPATIBILITY.md`.
- [x] GitHub repository description/homepage set, private vulnerability reporting and dependency vulnerability alerts enabled.
- [x] GitHub topic `dsh-plugin` added through the authenticated GitHub API.
- [x] Public repository state verified through GitHub API (README, LICENSE MIT, package.json and release files present on `main`).

## Requires account holders' publish credentials or UI

- [ ] Enable branch protection/rulesets for `main` as desired.
- [x] Published `@maplebytes/dsh-mobile-ui@0.7.3` publicly at `2026-12-29T08:34:12.425Z`; npm `dist-tags.latest` is `0.7.3`. The `0.0.0-stage` entry created at `08:31:03Z` is an npm staged-publishing placeholder, not the latest release and not installable as the release target.
- [x] Registry verification: `version=0.7.3`, MIT, author/contact, DSH `>=0.2.0-rc.1`, Node `>=22.13.0`, repository/homepage and `gitHead=695195683b0de5cb314dc4c7424e6f21c42a675b`. Registry tarball is byte-identical to local audited tgz (SHA-1 `6d3379f47922523d2521c21a6a2d1ebf649923ef`, 3,229,837 bytes, 218 files).
- [x] Installed the published package directly from npm with exact version `@maplebytes/dsh-mobile-ui@0.7.3` into a fresh isolated DSH profile. Health returned `{"ok":true,"name":"@maplebytes/dsh-mobile-ui","version":"0.7.3"}`; branded shell, hashed JS, patched PDF worker and manifest were served correctly.
- [x] Git annotated tag `v0.7.3` pushed and GitHub Release published at `https://github.com/XimfengYao/dsh-mobile-ui/releases/tag/v0.7.3`.
- [x] Forked `awesome-dsh-plugin/awesome-dsh-plugin`, added only `data/plugins/XimfengYao__dsh-mobile-ui.yml`, and submitted PR [#27888](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27888) with the repository's `release/PR_BODY.md`. Local validation with the official `scripts/lib/entries.mjs` passed; GitHub `PR check` passed completely (stale-fork guard, file placement, README sync, awesome-lint, entry/npm/screenshot tests and site build).
- [ ] Wait for the repository-age gate to self-heal. The only failing Submission gate item is `repository is 0.1 days old (needs 1) — nothing to do: this check re-runs by itself and should clear in about 23h`. Repository creation is `2026-12-29T07:43:41Z`; earliest `2026-12-30T07:43:41Z`. Do not push empty commits, close/reopen, or resubmit; the gate automatically re-runs every six hours.
- [ ] After merge verify listing on awesome-dsh-plugin.com and dsh-market.
- [ ] After merge verify listing on awesome-dsh-plugin.com and dsh-market.

## Post-publication install verification

```sh
dsh plugin --profile <fresh-profile> add @maplebytes/dsh-mobile-ui@0.7.3
node <dsh-install>/lib/bin.js <profile> --host 127.0.0.1 --no-open
curl http://127.0.0.1:32188/healthz
```

Pnpm may defer versions published less than about 24 hours earlier unless the exact version is named. Never paste npm/GitHub credentials into chat or repository files.

## v0.7.4 — mobile voice input + automatic prompt refinement (2026-12-30)

- [x] PC enablement probe uses real DSH `speechController` / `speechToText` services; absent services return `enabled:false` and render no microphone.
- [x] Mobile captures with browser MediaRecorder, decodes/downmixes/resamples locally to canonical 16 kHz mono PCM16 WAV; audio is uploaded only after the user stops, never streamed during capture or stored by the plugin.
- [x] Recognized speech appends to the live draft, then automatically calls the existing prompt optimizer with the current model; undo restores the raw recognized draft. Optimizer failure, empty recognition, cancelled recognition, missing browser support and denied microphone permission preserve usable state and show Chinese guidance.
- [x] Unit + browser verification: `73/73` node tests, `402` release assertions, TypeScript and clean build pass. Real Edge fake-microphone E2E confirmed canonical WAV header/base64, PC-off hides icon, ready flow auto-optimizes, undo recovers raw speech, existing draft is preserved, optimizer failure keeps raw text, empty recognition makes no optimizer call, and denied permission uploads nothing.
- [x] Packaged candidate installed into fresh isolated DSH `0.3.0-rc.2`. Without optional voice bundle: both speech services false and `/voice/status` `enabled:false`. With bundle enabled: both true, selected host-local `sensevoice-local`, phase `unprepared`, limits 120 s / 4 MiB; real WAV POST reached the speech controller and returned localized recognition failure on the unprepared clean profile.
- [x] Privacy/security docs disclose microphone audio, PC-selected local/cloud recognizer routing, possible cloud duration billing, automatic model draft processing, no recording storage and HTTPS requirement. DeepSeek MIT attribution added for adapted capture/resampling approach.
- [x] Owner published `@maplebytes/dsh-mobile-ui@0.7.4` at `2026-12-30T10:30:07.115Z`; npmjs and npmmirror both resolved `latest=0.7.4`. Registry reports MIT, DSH `>=0.2.0-rc.1`, Node `>=22.13.0`, `gitHead=f8dcef253c01661690cb1a7e687d002e129bdd6e`, 219 files, 3,348,522-byte tarball with SHA-1 `ee7eeb6cf2c43217715a21413b3e8cbaf3e52103`, byte-identical to the audited candidate and mirror copy.
- [x] Installed the published npm exact version into a fresh isolated DSH `0.3.0-rc.2` profile. Health returned `0.7.4`; served main bundle is `main.c783d3b240.js` (same production bundle used by the browser voice E2E); `/api/v1/meta` reported `speechController:true` and `speechToText:true`; real `/api/v1/voice/status` returned `enabled:true`, selected `sensevoice-local` and `unprepared` on that clean profile; voice route reached the real speech controller.

## v0.7.5 — composer voice placement + PC-style stop/send (2026-12-31)

- [x] Voice button moved after the flexible spacer and immediately before the rightmost primary action; idle/running geometry verified in Edge at 390×844: Voice→Send/Stop gap 3 px, primary right edge aligned to toolbar right, Optimize→Voice gap 71.2 px idle and 27.2 px running (dense queue/steer toolbar), rather than hugging Optimize.
- [x] Removed separate `.stop-btn` and its CSS. One primary `.send-btn` renders the stop-square icon (empty visible text, accessible label `终止当前运行`) while running; clicking it called the real mock Host cancel endpoint exactly once and the same button morphed back to the send arrow (`发送`).
- [x] Enter after completion sent the typed draft once (`mode=queue`), cleared the textarea, and the accepted run morphed the primary slot back to Stop. Shift+Enter and IME composition remain non-submitting via `isComposerSubmitKey`; existing active-run Enter queue/steer behavior is retained.
- [x] `75/75` unit tests, TypeScript, clean build, `407` release assertions pass. Both the composer interaction E2E and the v0.7.4 voice E2E passed against the final v0.7.5 production bundle with zero page errors. Candidate: `.artifacts/release/maplebytes-dsh-mobile-ui-0.7.5.tgz` (219 files, SHA-1 `800ec79fa749fecedad609e9d63b0349f82c6521`).
- [x] Owner published `@maplebytes/dsh-mobile-ui@0.7.5` to npm. Registry returned MIT, author/contact, DSH `>=0.2.0-rc.1`, Node `>=22.13.0`, `gitHead=b38fb2137b5d01e312fbbb22d86834d1fc7863ae`, `latest=0.7.5`, 219 files, 3,349,188-byte tarball SHA-1 `800ec79fa749fecedad609e9d63b0349f82c6521`. npmjs tarball, npmmirror tarball and audited candidate are byte-identical.
