# Security Policy

## Scope and supported versions

Security fixes are provided for the latest published version of `@maplebytes/dsh-mobile-ui` in this repository. Older or privately modified versions receive fixes on a best-effort basis only. Current release: **0.7.5**.

This plugin runs inside DeepSeek Harness with the permissions of your DSH process. A paired phone can read sessions and workspace files and can trigger agent actions exposed by DSH. Treat pairing credentials, the DSH account and the host computer as one trust boundary.

## Report a vulnerability privately

Email **987846224@qq.com** with:

- affected version, DSH version, OS/browser;
- a concise description and reproduction steps;
- impact and whether the issue needs a malicious website, a paired device, or only a network position;
- a minimal proof of concept if safe.

Do **not** open a public issue containing a live pairing link, ticket, credential/cookie, Cloudflare tunnel token, private conversation/file content or other secrets. Remove or rotate those values before sending any logs or screenshots. Do not test against other people's instances or data. We will coordinate a fix and disclosure in good faith; this volunteer project does not promise a bug bounty or a specific response deadline.

## Deployment guidance

- Keep the Host bound to loopback; do not port-forward port `32188` to the Internet.
- If using remote access, terminate HTTPS at a trusted provider such as your own Cloudflare Named Tunnel and keep Cloudflare account/tunnel credentials outside this plugin and outside this repository.
- Pair only devices you control, treat pairing URLs/QR codes as one-time passwords, and revoke lost devices immediately.
- Do not paste Cloudflare connector tokens, model API keys or DSH credentials into the public URL field, issues, screenshots or logs.
- Use a supported Node.js release and DSH version, update dependencies, and restrict who can log into the computer/server hosting DSH.
- A Cloudflare-tunneled deployment is not end-to-end encrypted against Cloudflare; evaluate whether that trust model fits your data before exposing sensitive content.
- Microphone access is requested by the phone browser only after an explicit tap on the voice button shown when the PC DSH voice service exists. The browser needs a secure context (HTTPS or localhost). Audio is sent only to the paired DSH Host, which forwards it to the PC-selected recognizer; the plugin neither persists recordings nor supplies speech-provider credentials. Grant microphone permission only to an origin you control, and remember that cloud recognition plus automatic prompt editing send content to the configured providers.

## Security model and limitations

- Pairing tickets are high-entropy, single-use and time-limited. The loopback admin console rejects public Hostnames and requires a local custom header for mutations. Device credentials are random, stored hashed at rest and checked timing-safely. Cookie-authenticated mobile APIs are the intended remote entry point.
- A compromised host, DSH process, browser, tunnel account or paired phone is outside what this plugin can secure.
- Filesystem previews are intentionally restricted to the session/workspace and are read-only; sandboxed static HTML previews disable scripts and same-origin access. PDF/Office/Markdown renderers remain third-party code with their own security history.
- TLS confidentiality in transit depends on your HTTPS tunnel; loopback uses plain HTTP locally. Local `auth.json` contains hashed credentials and device metadata but is not encrypted at rest.
- This plugin is not a substitute for secure remote-access architecture, endpoint protection, backups or legal/compliance review. See [PRIVACY.md](PRIVACY.md) for data flows and retention.
