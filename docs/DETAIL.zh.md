# @maplebytes/dsh-mobile-ui

把 DSH 的会话、输入、审批和产物带到手机上。插件在 `127.0.0.1` 上启动独立移动服务，由你自己的 Cloudflare 命名隧道指向它；它不下载或启动 `cloudflared`。

## 使用

1. 安装并启用本插件后，在管理端打开 `http://127.0.0.1:32188/admin` 或 DSH 的「手机访问」入口。
2. 在管理页填写你的公开 HTTPS 地址（例如 `https://dsh.example.com`），把外部 Named Tunnel 的 Public Hostname 指向 `http://127.0.0.1:32188`。
3. 生成配对票，用手机打开链接或扫码。配对票默认 7 天有效、只能兑换一次；兑换后该手机成为长期设备，直到你在管理页撤销。
4. 电脑端 DSH 开启可选语音输入服务后，手机输入框出现麦克风。完成录音后沿用电脑端所选识别服务转写，随后自动调用已有提示词整理，把结果放入输入框；撤销可恢复原始识别文字，整理失败时保留原文。

## 安全与隐私

- 插件只监听回环地址，不暴露 DSH 官方端口，也不管理 Cloudflare Token。
- 配对票在 URL 片段中；兑换后使用 HttpOnly、SameSite=Strict、HTTPS 下带 Secure 的 Cookie。密钥只保存哈希，设备名称、User-Agent、平台和时间戳等元数据仍保存在本机数据目录。
- 已配对手机可在 DSH 权限范围内读取会话/工作区文件并触发操作，请只配对自有设备。
- 提示词整理会通过 DSH 将草稿发送给当前模型，可能计费，不写入会话记录。
- 语音只在点击结束录音后上传，并交给电脑端 DSH 已选的识别服务；云端识别可能按音频时长计费，插件不保存录音。自动提示词整理会把草稿交给当前模型，不会发送会话消息。
- 经 Cloudflare 的流量由 Cloudflare 终止 TLS，不是对 Cloudflare 的端到端加密。

完整说明见包内 `README.zh.md`、`PRIVACY.md` 与 `SECURITY.md`。联系：987846224@qq.com。MIT 协议，非 DeepSeek 或 Cloudflare 官方项目。
