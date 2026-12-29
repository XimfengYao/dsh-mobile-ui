/** Standalone loopback-only pairing console and Cloudflare setup guide. */
export function renderAdminPage(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="icon" href="data:,">
  <title>@maplebytes/dsh-mobile-ui · 配对管理</title>
  <style>
    :root{color-scheme:light dark;--bg:#f6f5f2;--card:#fff;--ink:#17202a;--muted:#68717b;--line:#e5e2dc;--brand:#3157d5;--brand-soft:#eef2ff;--danger:#c7393d;--ok:#18805a;--warn:#9a5b13;--warn-bg:#fff6e8;--code:#f1f0ec}
    @media(prefers-color-scheme:dark){:root{--bg:#111418;--card:#1a1f26;--ink:#eef2f6;--muted:#98a3af;--line:#2b333d;--brand:#8098ff;--brand-soft:#1e2742;--danger:#ff777b;--ok:#54cf9d;--warn:#f3ba72;--warn-bg:#2b2115;--code:#12161b}}
    *{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
    main{max-width:940px;margin:0 auto;padding:32px 22px 80px}h1{font-size:28px;letter-spacing:-.03em;margin:0 0 4px}h2{font-size:19px;line-height:1.35;margin:0 0 12px;letter-spacing:-.015em}h3{font-size:15px;margin:0 0 6px}p{margin:6px 0;color:var(--muted)}a{color:var(--brand)}[hidden]{display:none!important}
    .top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:18px}.badge{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);background:var(--card);padding:5px 11px;border-radius:999px;font-size:12px;color:var(--muted);white-space:nowrap}.dot{width:7px;height:7px;border-radius:50%;background:var(--ok)}
    .tabs{display:flex;align-items:center;gap:5px;padding:4px;background:var(--card);border:1px solid var(--line);border-radius:13px;margin-bottom:20px;width:max-content;max-width:100%}.tab{appearance:none;border:0;background:transparent;border-radius:9px;padding:8px 15px;color:var(--muted);font-weight:650;font-size:13px;white-space:nowrap}.tab.active{background:var(--ink);color:var(--card)}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:16px}.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:20px;box-shadow:0 1px 2px rgba(0,0,0,.03);min-width:0}
    label{display:block;font-size:12px;color:var(--muted);font-weight:600;margin:12px 0 5px}input,select{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:inherit}input:focus{outline:2px solid color-mix(in srgb,var(--brand) 35%,transparent);border-color:var(--brand)}button,.btn{font:inherit;cursor:pointer;border:1px solid var(--line);border-radius:10px;padding:8px 13px;background:var(--card);color:var(--ink);font-weight:600;line-height:1.45;text-decoration:none;display:inline-flex;align-items:center;gap:6px}button:hover,.btn:hover{border-color:color-mix(in srgb,var(--ink) 28%,var(--line))}button.primary{background:var(--ink);color:var(--card);border-color:var(--ink)}button.danger{color:var(--danger)}button.ghost{border-color:transparent;background:transparent;color:var(--brand);padding-left:8px;padding-right:8px}button:disabled{opacity:.5;cursor:default}.row{display:flex;align-items:center;justify-content:space-between;gap:12px}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
    .pair{display:grid;grid-template-columns:190px 1fr;gap:18px;align-items:center}.qr{background:#fff;padding:10px;border-radius:14px;min-height:190px;display:grid;place-items:center}.qr img,.qr canvas{display:block;max-width:100%}.link{font:12px/1.6 ui-monospace,Consolas,monospace;word-break:break-all;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px}
    .countdown{font-variant-numeric:tabular-nums;color:var(--ink);font-weight:650}.muted{color:var(--muted)}.device,.empty{border-top:1px solid var(--line);padding:12px 0}.device:last-child{padding-bottom:0}.device strong{display:block}.small{font-size:12px}.toast{position:fixed;left:50%;bottom:22px;transform:translate(-50%,16px);opacity:0;pointer-events:none;background:var(--ink);color:var(--card);padding:9px 16px;border-radius:999px;transition:.2s;font-size:13px;z-index:20}.toast.show{opacity:1;transform:translate(-50%,0)}code{font:12px/1.55 ui-monospace,Consolas,monospace;word-break:break-word;background:var(--code);border-radius:5px;padding:1px 5px}.note{border-left:3px solid var(--brand);padding:2px 0 2px 11px;margin:12px 0;color:var(--muted);font-size:13px}.note.safe{border-color:var(--ok)}.note.warn{border-color:var(--warn);color:var(--warn)}
    .hero{padding:25px 26px 24px;background:linear-gradient(135deg,var(--card),var(--brand-soft));border:1px solid var(--line);border-radius:20px;margin-bottom:16px}.eyebrow{font-size:11px;font-weight:750;letter-spacing:.12em;color:var(--brand);text-transform:uppercase;margin-bottom:8px}.hero h2{font-size:25px;margin-bottom:8px}.hero p{max-width:700px;font-size:14px}.pills{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px}.pill{font-size:11px;font-weight:650;border:1px solid color-mix(in srgb,var(--brand) 25%,var(--line));background:var(--card);border-radius:999px;padding:3px 9px;color:var(--ink)}
    .flow{display:grid;grid-template-columns:1fr auto 1fr auto 1fr auto 1fr;align-items:stretch;gap:7px;margin:16px 0}.flow-node{background:var(--card);border:1px solid var(--line);border-radius:13px;padding:12px 10px;text-align:center;min-width:0}.flow-node b{display:block;font-size:12px}.flow-node small{display:block;color:var(--muted);font-size:10.5px;margin-top:2px;overflow-wrap:anywhere}.flow-arrow{display:grid;place-items:center;color:var(--brand);font-weight:800;font-size:16px}.guide-layout{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:16px;align-items:start}.steps{display:grid;gap:13px;min-width:0}.step{background:var(--card);border:1px solid var(--line);border-radius:17px;padding:18px 20px;min-width:0}.step-head{display:flex;gap:10px;align-items:flex-start;margin-bottom:6px}.step-no{flex:none;width:28px;height:28px;border-radius:9px;background:var(--ink);color:var(--card);display:grid;place-items:center;font-weight:750;font-size:12px}.step h3{font-size:16px;margin:2px 0 0}.step p,.step li{font-size:13.5px;color:var(--muted);line-height:1.68}.step ul,.step ol{margin:7px 0;padding-left:19px}.step li{margin:4px 0}.step strong{color:var(--ink);font-weight:650}.aside{display:grid;gap:13px;position:sticky;top:16px}.side-card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px}.side-card h3{font-size:13px;margin-bottom:7px}.side-card ul{margin:0;padding-left:17px;font-size:12px;color:var(--muted);line-height:1.7}.side-card p{font-size:12px}.fieldrow{display:grid;grid-template-columns:130px 1fr;gap:8px;align-items:center;margin:7px 0;font-size:13px}.fieldrow b{font-size:12px;color:var(--muted);font-weight:600}.fieldrow span{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:6px 9px;font:12px ui-monospace,Consolas,monospace;overflow-wrap:anywhere}.codebox{position:relative;background:var(--code);border:1px solid var(--line);border-radius:11px;padding:11px 70px 11px 12px;margin:9px 0;font:12px/1.65 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.codebox button{position:absolute;right:6px;top:6px;padding:3px 8px;font-size:10.5px;border-radius:7px}.trouble{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-top:12px}.trouble-item{border:1px solid var(--line);border-radius:12px;padding:11px 12px;background:var(--bg)}.trouble-item b{display:block;font-size:12.5px;margin-bottom:3px}.trouble-item span{font-size:12px;color:var(--muted);line-height:1.6}.tag{display:inline-block;border-radius:6px;padding:1px 6px;font:650 10.5px ui-monospace,Consolas,monospace;background:var(--brand-soft);color:var(--brand);margin-right:4px}.guide-foot{margin-top:16px;background:var(--warn-bg);border:1px solid color-mix(in srgb,var(--warn) 25%,var(--line));border-radius:15px;padding:15px 18px}.guide-foot strong{font-size:13px}.guide-foot p{font-size:12px;margin-top:4px}
    @media(max-width:760px){.guide-layout{grid-template-columns:1fr}.aside{position:static;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.flow{grid-template-columns:1fr}.flow-arrow{transform:rotate(90deg);height:16px}.steps{gap:10px}.hero{padding:20px}.hero h2{font-size:22px}}
    @media(max-width:620px){main{padding:22px 14px 70px}.pair{grid-template-columns:1fr}.qr{width:190px;margin:0 auto}.fieldrow{grid-template-columns:100px 1fr}.step{padding:16px}.top{gap:8px}}
  </style>
  <style>
    .modal-backdrop{position:fixed;inset:0;z-index:50;background:rgba(9,15,24,.48);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:20px;animation:modalFade .14s ease-out}
    .modal-card{width:min(410px,100%);background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:18px;padding:22px;box-shadow:0 24px 70px rgba(8,15,28,.28);animation:modalRise .16s cubic-bezier(.2,.8,.25,1)}
    .modal-symbol{width:38px;height:38px;border-radius:11px;background:color-mix(in srgb,var(--danger) 12%,var(--card));color:var(--danger);display:grid;place-items:center;font-weight:800;font-size:19px;margin-bottom:12px}
    .modal-card h3{font-size:17px;line-height:1.35;margin:0 0 6px}.modal-card p{font-size:13px;line-height:1.68;color:var(--muted);margin:0}.modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:19px}.modal-actions button{min-width:78px;justify-content:center}.modal-actions button.confirm-danger{background:var(--danger);border-color:var(--danger);color:#fff}.modal-actions button.confirm-primary{background:var(--ink);border-color:var(--ink);color:var(--card)}
    @keyframes modalFade{from{opacity:0}to{opacity:1}}@keyframes modalRise{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
    @media(prefers-reduced-motion:reduce){.modal-backdrop,.modal-card{animation:none}}
  </style>
</head>
<body>
<main>
  <header class="top"><div><h1>@maplebytes/dsh-mobile-ui</h1><p>把 DeepSeek Harness 安全地带到你的手机。</p></div><span class="badge"><span class="dot"></span><span id="status">连接中…</span></span></header>
  <nav class="tabs" aria-label="管理页面"><button type="button" class="tab active" data-tab="console">配对与控制台</button><button type="button" class="tab" data-tab="guide">Cloudflare 接入教程</button></nav>

  <div id="consolePage">
    <div class="grid">
      <section class="card">
        <h2>连接到手机</h2>
        <p>生成一张 7 天有效的配对票，在手机上打开后成为该设备的长期凭据，直到你在电脑上撤销。</p>
        <div class="actions"><button id="createTicket" class="primary">生成配对票</button><button id="cancelTicket" hidden>作废当前票</button></div>
        <div id="pairBox" hidden style="margin-top:18px">
          <div class="pair"><div class="qr" id="qr"></div><div><div class="muted small">在手机浏览器打开 · 仅可使用一次</div><div class="link" id="pairLink"></div><p style="margin-top:10px">剩余有效时间：<span class="countdown" id="countdown">—</span></p><div class="actions"><button id="copyLink">复制链接</button></div></div></div>
        </div>
        <div class="note safe"><strong>一次性 · 一票一设备。</strong>第一台用该票成功配对的设备会获得独立随机生成的凭据，并永久记录与这张票的绑定关系。复制链接或换一台设备再次使用会被拒绝。</div>
      </section>
      <section class="card">
        <h2>接入与设置</h2>
        <label for="publicUrl">公开地址（Cloudflare 自定义域名）</label><input id="publicUrl" placeholder="https://dsh.example.com" spellcheck="false" autocomplete="off">
        <div class="row" style="margin-top:14px"><div><strong>本机回环地址</strong><div class="muted small" id="localUrl">—</div></div><button type="button" class="ghost" data-open-guide>查看教程 →</button></div>
        <label>外部 cloudflared 应指向</label><div class="link" id="snippet">—</div>
        <div class="actions"><button id="saveSettings" class="primary">保存公开地址</button><button type="button" data-open-guide>Cloudflare 自定义域名教程</button></div>
        <p class="small">@maplebytes/dsh-mobile-ui 只监听本机回环端口，不下载、不启动 cloudflared，也不需要 Cloudflare API Token。保存公开地址后才能生成可供手机访问的配对链接。</p>
      </section>
    </div>
    <section class="card" style="margin-top:16px">
      <h2>已配对设备</h2>
      <div id="devices"><div class="empty muted">尚未配对设备。</div></div>
      <div class="actions"><button id="revokeAll" class="danger" hidden>撤销全部设备</button></div>
    </section>
  </div>

  <section id="guidePage" hidden aria-label="Cloudflare 自定义域名接入教程">
    <div class="hero">
      <div class="eyebrow">HTTPS · Named Tunnel · Local 32188</div>
      <h2>Cloudflare 自定义域名接入本地 32188</h2>
      <p>让 <code>https://dsh.example.com</code> 这样的自有域名经 Cloudflare 加密回源到你电脑上的 <code>http://127.0.0.1:32188</code>。无需公网 IP、无需路由器端口映射，也不要把 32188 暴露到公网。</p>
      <div class="pills"><span class="pill">Named Tunnel（固定域名）</span><span class="pill">仅回环监听</span><span class="pill">外部 cloudflared</span><span class="pill">约 10 分钟</span></div>
    </div>

    <div class="card">
      <div class="flow" aria-label="流量路径">
        <div class="flow-node"><b>手机浏览器</b><small>https://dsh.example.com</small></div><div class="flow-arrow">→</div>
        <div class="flow-node"><b>Cloudflare 边缘</b><small>TLS 终止 · 自定义域名 DNS</small></div><div class="flow-arrow">→</div>
        <div class="flow-node"><b>cloudflared 隧道</b><small>你自行安装的外部服务 · 仅出站连接</small></div><div class="flow-arrow">→</div>
        <div class="flow-node"><b>本机回环入口</b><small>http://127.0.0.1:32188</small></div>
      </div>
      <div class="note"><strong>职责边界：</strong>Cloudflare 与 cloudflared 由你自己管理，本插件不读取或保存隧道 Token，也不下载、启动或重启 cloudflared。本插件的管理页仅限本机访问；公网只暴露手机 PWA/API，入口是配对登录。</div>
    </div>

    <div class="guide-layout" style="margin-top:16px">
      <div class="steps">
        <article class="step">
          <div class="step-head"><span class="step-no">1</span><h3>准备自有域名与 Cloudflare 账户</h3></div>
          <ul>
            <li>准备一个你控制的域名（示例统一用 <code>example.com</code>，请替换成自己的域名）。</li>
            <li>在 Cloudflare 添加该站点，并把域名的权威 DNS（Name Servers）指向 Cloudflare。域名状态需为 <strong>Active</strong>。</li>
            <li>只需要一个子域名，例如 <code>dsh.example.com</code>；不要求网站根域名本身有页面。Cloudflare 会自动签发边缘 HTTPS 证书。</li>
          </ul>
        </article>

        <article class="step">
          <div class="step-head"><span class="step-no">2</span><h3>创建 Named Tunnel 并让外部连接器上线</h3></div>
          <ol>
<li>打开 Cloudflare Dashboard，在左侧栏进入 <strong>Networking → Tunnels</strong>（旧版界面可能在 <strong>Zero Trust → Networks → Tunnels</strong>），点击右上角 <strong>Create Tunnel</strong>，连接器类型选 <strong>Cloudflared</strong>，起一个名字（例如 <code>dsh-mobile</code>）。</li>
            <li>选择你的操作系统（本机是 Windows 则选 Windows），按页面给出的官方步骤安装并运行外部连接器。它应当作为一个独立服务常驻，而不是由本插件启动。</li>
            <li>Windows 上以管理员 PowerShell 安装连接器服务的命令形如（<strong>Token 从 Cloudflare 页面复制，只显示一次，不要发给我或贴到聊天里</strong>）：</li>
          </ol>
          <div class="codebox"><button type="button" data-copy="cmdWindows">复制</button><span id="cmdWindows">cloudflared.exe service install &lt;你的 TUNNEL_TOKEN&gt;</span></div>
          <p>Linux 上对应形如 <code>sudo cloudflared service install &lt;TOKEN&gt;</code>；其他安装方式（Docker、macOS）以 Cloudflare 控制台当前给出的命令为准。安装完成后回到 Tunnel 页面，确认连接器状态为 <strong>Healthy / Connected</strong>。</p>
          <div class="note warn">不要把隧道 Token 写进本插件的公开地址，也不要使用 <code>cloudflared tunnel --url http://127.0.0.1:32188</code> 的临时 Quick Tunnel 作为长期方案：它每次地址都会变化，不适合作为固定配对入口。</div>
        </article>

        <article class="step">
          <div class="step-head"><span class="step-no">3</span><h3>在隧道中添加 Public Hostname，指向本地 32188</h3></div>
          <p>打开刚创建的 Tunnel → <strong>Public Hostname</strong> → <strong>Add a public hostname</strong>，按下表填写：</p>
          <div class="fieldrow"><b>Subdomain</b><span>dsh（可自定义）</span></div>
          <div class="fieldrow"><b>Domain</b><span>example.com（你的域名）</span></div>
          <div class="fieldrow"><b>Path</b><span>留空（不要填 /admin）</span></div>
          <div class="fieldrow"><b>Service · Type</b><span>HTTP</span></div>
          <div class="fieldrow"><b>Service · URL</b><span>127.0.0.1:32188</span></div>
          <p>完整对外地址就是 <code>https://dsh.example.com</code>。服务类型不要选 HTTPS（本机 32188 是 HTTP 回环），也不要填公网 IP 或 0.0.0.0。保存后 Cloudflare 通常会为该子域名自动创建一条指向隧道的代理 DNS 记录，<strong>不要手工改成 A 记录指向你的家用 IP</strong>。</p>
          <p>可选：仅对 <code>127.0.0.1:32188</code> 生效。若你不要管理端在公网出现，也不用发布额外路径——本插件的 <code>/admin</code> 与 <code>/admin-api</code> 始终只接受本机回环请求，经公网访问会返回 404。</p>
        </article>

        <article class="step">
          <div class="step-head"><span class="step-no">4</span><h3>验证公网入口已通到本机插件</h3></div>
          <p>确认 DSH 正在运行，本机浏览器能打开 <code>http://127.0.0.1:32188/admin</code>，然后在电脑上验证公网健康检查（替换为你的域名）：</p>
          <div class="codebox"><button type="button" data-copy="cmdVerify">复制</button><span id="cmdVerify">curl.exe -sS https://dsh.example.com/healthz</span></div>
          <p>预期返回类似 <code>{"ok":true,"name":"@maplebytes/dsh-mobile-ui","version":"…"}</code> 的 JSON。PowerShell 也可用 <code>Invoke-RestMethod https://dsh.example.com/healthz</code>。手机浏览器打开同一地址应看到配对页，而不是 Cloudflare 错误页。</p>
        </article>

        <article class="step">
          <div class="step-head"><span class="step-no">5</span><h3>回到本插件保存公开地址并配对手机</h3></div>
          <ol>
            <li>回到上方 <strong>配对与控制台</strong> 的「接入与设置」。</li>
            <li>在「公开地址」填入完整来源 <code>https://dsh.example.com</code>：使用 <strong>https://</strong>，只写域名，不加末尾斜杠、不加 <code>/admin</code>、不带配对参数。点击「保存公开地址」。</li>
            <li><strong>保存后重新生成一张配对票</strong>。旧票或保存地址前生成的链接不会自动变成新域名。</li>
            <li>只在你信任的手机上打开链接或扫描二维码。成功配对后地址栏会去除配对参数，只留下正常 PWA；之后重新打开不需要再次配对。</li>
          </ol>
          <div class="note safe"><strong>配对票如何防复制滥用：</strong>每张票只能成功兑换一次。首次成功兑换时，服务器立即原子地作废旧票并为该设备生成独立随机凭据（仅存哈希）；票与该设备 ID 绑定。同一链接再打开、转发给别人或换浏览器使用都会返回无效。重新生成票会立刻作废上一张未用票；如手机丢失可在已配对设备列表立即撤销。</div>
        </article>

        <div class="card">
          <h2>常见问题排查</h2>
          <div class="trouble">
            <div class="trouble-item"><b><span class="tag">502 / 530 / 1033</span>隧道未连接</b><span>cloudflared 服务没有运行、Token 失效或连接器不 Healthy。查看外部 cloudflared 服务状态与日志；本插件不管理该服务。</span></div>
            <div class="trouble-item"><b><span class="tag">404</span>域名或路径不匹配</b><span>确认 Public Hostname 的 Subdomain + Domain 与访问地址完全一致、Path 留空。管理页在公网返回 404 是主动隔离，不是故障。</span></div>
            <div class="trouble-item"><b><span class="tag">403 / 配对失败</span>公开地址未对齐</b><span>确认公开地址与隧道域名同源且无末尾路径，保存后重新生成票。若开了 Cloudflare Access，请勿用它拦截移动 API；可关闭该主机的 Access，仅用插件配对与设备 Cookie。</span></div>
            <div class="trouble-item"><b><span class="tag">链接已使用</span>一次性保护生效</b><span>一张票只能绑定一台设备。再次打开同一链接必然失败；请在电脑管理页重新生成一张新票，并只发给要配对的那台设备。</span></div>
            <div class="trouble-item"><b><span class="tag">旧界面</span>PWA 缓存或旧版本</b><span>确认已重启加载最新插件并刷新公网页面。静态资源走网络优先策略；仍有旧页面时关闭标签页重开或清除该站点缓存。</span></div>
            <div class="trouble-item"><b><span class="tag">Console CSP</span>Cloudflare Web Analytics</b><span>如控制台出现 static.cloudflareinsights.com 被 CSP 拦截，是 Cloudflare 自动注入的统计脚本被主动拒绝，不影响聊天。可在 Cloudflare 关闭该站点的 Web Analytics 消除提示。</span></div>
          </div>
        </div>
      </div>

      <aside class="aside" aria-label="接入速查">
        <div class="side-card"><h3>最小配置速查</h3><div class="fieldrow" style="grid-template-columns:1fr"><span>Public Hostname：dsh.example.com</span><span>Service：HTTP / 127.0.0.1:32188</span><span>插件公开地址：https://dsh.example.com</span></div></div>
        <div class="side-card"><h3>安全边界</h3><ul><li>不开放路由器 32188 端口，不做公网端口转发。</li><li>不用 <code>0.0.0.0</code> 作为 cloudflared 回源地址。</li><li>配对票一次性、7 天过期，只发给自己的手机。</li><li>凭据是 HttpOnly + Secure + SameSite Cookie；公网只接受 HTTPS。</li><li>Tunnel Token 只保存在你的外部 cloudflared 中。</li><li>撤销设备立即生效；撤销全部会登出所有手机。</li></ul></div>
        <div class="side-card"><h3>需要准备</h3><ul><li>Cloudflare 托管的域名</li><li>外部的 cloudflared 连接器（独立服务）</li><li>本机运行的 DSH + @maplebytes/dsh-mobile-ui</li></ul></div>
      </aside>
    </div>
<div class="guide-foot"><strong>Cloudflare 官方入口（自行在浏览器打开）</strong><p>控制台：dash.cloudflare.com → 左侧栏 Networking → Tunnels（界面仍显示旧版菜单时走 Zero Trust → Networks → Tunnels）→ 右上角 Create Tunnel。Cloudflare 的界面名称可能更新，字段含义不变：自定义主机名必须通过命名隧道回源到本机 <code>http://127.0.0.1:32188</code>，然后在插件里保存同一 HTTPS 公开地址再配对。</p></div>
  </section>
</main>
<div class="modal-backdrop" id="confirmModal" hidden>
  <div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmMessage">
    <div class="modal-symbol" aria-hidden="true">!</div>
    <h3 id="confirmTitle">确认操作</h3>
    <p id="confirmMessage"></p>
    <div class="modal-actions"><button type="button" id="confirmCancel">取消</button><button type="button" id="confirmOk" class="confirm-danger">确认</button></div>
  </div>
</div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>
const $ = (id) => document.getElementById(id)
const headers = {'content-type':'application/json','x-dsh-mobile-admin':'1'}
let state = null, pending = null, timer = null
function toast(t){const el=$('toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2400)}
async function api(path, opts={}){const r=await fetch('/admin-api'+path,{...opts,headers:{...headers,...(opts.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data?.error?.message||data?.error||('HTTP '+r.status));return data}
function fmtTime(t){return t?new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—'}
function showTab(name){const guide=name==='guide';$('consolePage').hidden=guide;$('guidePage').hidden=!guide;for(const b of document.querySelectorAll('.tab'))b.classList.toggle('active',b.dataset.tab===(guide?'guide':'console'));try{history.replaceState(null,'',guide?'#guide':'#admin')}catch(e){}window.scrollTo({top:0})}
for(const b of document.querySelectorAll('.tab'))b.onclick=()=>showTab(b.dataset.tab)
for(const b of document.querySelectorAll('[data-open-guide]'))b.onclick=()=>showTab('guide')
window.addEventListener('hashchange',()=>showTab(location.hash==='#guide'?'guide':'console'))
for(const b of document.querySelectorAll('[data-copy]'))b.onclick=async()=>{try{await navigator.clipboard.writeText($(b.dataset.copy).textContent);toast('已复制，请替换示例域名或占位 Token')}catch(e){toast('请手动选择并复制')}}
let confirmResolve=null,confirmFocus=null
function askConfirm(opts){return new Promise((resolve)=>{confirmResolve=resolve;confirmFocus=document.activeElement;$('confirmTitle').textContent=opts.title;$('confirmMessage').textContent=opts.message;const ok=$('confirmOk');ok.textContent=opts.confirmLabel||'确认';ok.className=opts.danger?'confirm-danger':'confirm-primary';$('confirmModal').hidden=false;setTimeout(()=>$('confirmCancel').focus(),0)})}
function settleConfirm(value){if(!confirmResolve)return;const resolve=confirmResolve;confirmResolve=null;$('confirmModal').hidden=true;const previous=confirmFocus;confirmFocus=null;try{if(previous&&previous.isConnected&&!previous.disabled)previous.focus()}catch(e){}resolve(value)}
$('confirmCancel').onclick=()=>settleConfirm(false);$('confirmOk').onclick=()=>settleConfirm(true);$('confirmModal').onclick=(e)=>{if(e.target===$('confirmModal'))settleConfirm(false)};document.addEventListener('keydown',(e)=>{if(e.key==='Escape'&&!$('confirmModal').hidden){e.preventDefault();e.stopPropagation();settleConfirm(false)}if(e.key==='Tab'&&!$('confirmModal').hidden){const a=$('confirmCancel'),b=$('confirmOk');if(e.shiftKey&&document.activeElement===a){e.preventDefault();b.focus()}else if(!e.shiftKey&&document.activeElement===b){e.preventDefault();a.focus()}}})
function renderDevices(list){const box=$('devices');if(!list.length){box.innerHTML='<div class="empty muted">尚未配对设备。</div>';$('revokeAll').hidden=true;return}$('revokeAll').hidden=false;box.innerHTML='';for(const d of list){const row=document.createElement('div');row.className='device';const left=document.createElement('div');const name=document.createElement('strong');name.textContent=d.name||'移动设备';const meta=document.createElement('div');meta.className='muted small';meta.textContent='最近使用 '+fmtTime(d.lastSeenAt)+' · 配对于 '+fmtTime(d.createdAt)+(d.pairedByTicketId?' · 一次性票 #'+d.pairedByTicketId+' 已绑定此设备':'');left.append(name,meta);const btn=document.createElement('button');btn.textContent='撤销';btn.className='danger';btn.onclick=async()=>{if(btn.dataset.busy)return;const ok=await askConfirm({title:'撤销这台设备？',message:'「'+name.textContent+'」会立即失去全部访问权限，需要重新生成配对票才能再次连接。',confirmLabel:'确认撤销',danger:true});if(!ok)return;btn.dataset.busy='1';btn.disabled=true;try{await api('/devices/'+encodeURIComponent(d.id),{method:'DELETE'});await refresh();toast('设备已撤销')}catch(e){btn.disabled=false;delete btn.dataset.busy;toast(e.message)}};const wrap=document.createElement('div');wrap.className='row';wrap.append(left,btn);row.append(wrap);box.append(row)}}
function tick(){if(!pending){$('countdown').textContent='—';return}const left=Math.max(0,pending.expiresAt-Date.now());if(left<=0){pending=null;$('pairBox').hidden=true;$('cancelTicket').hidden=true;return}const d=Math.floor(left/86400000),h=Math.floor(left%86400000/3600000),m=Math.floor(left%3600000/60000),s=Math.floor(left%60000/1000);$('countdown').textContent=(d?d+' 天 ':'')+(h?h+' 小时 ':'')+m+' 分 '+String(s).padStart(2,'0')+' 秒'}
function renderSettings(s){$('status').textContent=s.running?'回环服务运行中':'服务未启动';$('localUrl').textContent=s.localUrl;$('snippet').textContent='http://127.0.0.1:'+s.port;$('publicUrl').value=s.publicUrl||''}
async function createTicket(){try{const r=await api('/ticket',{method:'POST',body:'{}'});pending=r.ticket;const res=await api('/qr?url='+encodeURIComponent(pending.url));$('qr').innerHTML=res.svg;$('pairLink').textContent=pending.url;$('pairBox').hidden=false;$('cancelTicket').hidden=false;tick();if(!timer)timer=setInterval(tick,1000)}catch(e){toast(e.message)}}
async function refresh(){try{state=await api('/bootstrap');renderSettings(state.settings);renderDevices(state.devices)}catch(e){$('status').textContent='加载失败';toast(e.message)}}
$('createTicket').onclick=createTicket;$('saveSettings').onclick=async()=>{try{const r=await api('/settings',{method:'PATCH',body:JSON.stringify({publicUrl:$('publicUrl').value})});state.settings=r.settings;renderSettings(r.settings);toast(r.settings.publicUrl?'已保存公开地址，请重新生成配对票':'已清除公开地址')}catch(e){toast(e.message)}};$('cancelTicket').onclick=async()=>{await api('/ticket',{method:'DELETE'});pending=null;$('pairBox').hidden=true;$('cancelTicket').hidden=true;toast('配对票已作废')};$('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText($('pairLink').textContent);toast('链接已复制，仅可兑换一次')}catch(e){toast('请长按链接复制')}};$('revokeAll').onclick=async()=>{const btn=$('revokeAll');if(btn.disabled||btn.dataset.busy)return;const ok=await askConfirm({title:'撤销全部已配对设备？',message:'所有已配对的手机都会立即退出，需要重新生成配对票并逐台配对才能恢复访问。此操作不会影响电脑端 DSH。',confirmLabel:'全部撤销',danger:true});if(!ok)return;btn.dataset.busy='1';btn.disabled=true;try{await api('/devices',{method:'DELETE'});await refresh();toast('全部设备已撤销')}catch(e){toast(e.message)}finally{btn.disabled=false;delete btn.dataset.busy}};
if(location.hash==='#guide')showTab('guide');else showTab('console');refresh()
</script>
</body></html>`
}
