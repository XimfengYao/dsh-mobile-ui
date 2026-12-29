# @maplebytes/dsh-mobile-ui

Continue DSH sessions, answer approvals and preview artifacts from a self-hosted mobile PWA. The plugin starts a loopback service on `127.0.0.1`; your own Cloudflare Named Tunnel points to it. It never downloads or launches `cloudflared`.

## Use

1. Install and enable the plugin, then open `http://127.0.0.1:32188/admin` or the DSH mobile launch button on the desktop.
2. Enter your public HTTPS origin (for example `https://dsh.example.com`) and point the tunnel's Public Hostname at `http://127.0.0.1:32188`.
3. Generate a pairing ticket and open it on your phone. Tickets are single-use and valid for seven days by default; a redeemed device remains paired until revoked.

## Security and privacy

- Loopback only; the plugin does not expose DSH's server port or manage Cloudflare tokens.
- The pairing ticket travels in the URL fragment. Redemption sets an HttpOnly, SameSite=Strict cookie, Secure over HTTPS. Credentials are stored as hashes; device name, User-Agent, platform and timestamps remain as local metadata.
- A paired phone can read sessions/workspace files and trigger actions allowed by DSH permissions. Pair only your own devices.
- Prompt editing sends the draft to the selected model through DSH and may incur usage charges. It does not send a chat message or deliberately save history.
- Cloudflare terminates TLS for tunneled traffic; this is not end-to-end encryption with respect to Cloudflare.

Full details: `README.md`, `PRIVACY.md`, `SECURITY.md`. Contact: 987846224@qq.com. MIT License. Not affiliated with or endorsed by DeepSeek or Cloudflare.
