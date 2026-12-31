# @maplebytes/dsh-mobile-ui

[English](README.md) | 简体中文

面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的自托管手机端 PWA。在手机上继续自己的 DSH 对话，实时查看回答、思考和工具过程，发送消息、处理审批、预览工作区文件并管理后台任务。

**版本 0.7.5 · MIT 协议 · 联系邮箱：[987846224@qq.com](mailto:987846224@qq.com)**

> 社区开源项目，与 DeepSeek、Cloudflare 均无隶属关系，也未获得其官方背书。

## 界面截图

以下由实际构建的移动端界面配合虚构演示数据截取，不含真实用户会话或工作区。

<table>
<tr>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/home.png" width="210" alt="手机首页展示工作区和会话"><br><sub><b>首页：继续工作，不必回到桌前</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/home-menu.png" width="210" alt="工作区菜单：新建会话、文件预览、重命名、移除"><br><sub><b>… 快捷菜单，常用操作一步直达</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/live-process.png" width="210" alt="运行中的思考和工具步骤合并展示"><br><sub><b>思考与工具过程实时可见</b></sub></td>
</tr>
<tr>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/completed-process.png" width="210" alt="全宽回答与统一折叠的已完成过程"><br><sub><b>全宽清晰回答，结束后只留一行「已完成」</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/prompt-editor.png" width="210" alt="优化后的提示词多行完整显示"><br><sub><b>整理提示词，多行完整显示</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/directory-picker.png" width="210" alt="电脑目录选择器：盘符、面包屑和绝对路径"><br><sub><b>任选电脑目录，快速登记新工作区</b></sub></td>
</tr>
<tr>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/new-workspace.png" width="210" alt="选择新工作区后进入新会话"><br><sub><b>新工作区选好即可开始对话</b></sub></td>
<td align="center"><img src="https://raw.githubusercontent.com/XimfengYao/dsh-mobile-ui/main/docs/screenshots/prompt-editor-undo.png" width="210" alt="撤销后恢复原文并完整显示"><br><sub><b>撤销恢复原文，文字完整不被遮挡</b></sub></td>
</tr>
</table>

同样的 8 张图也列在 [screenshots.json](screenshots.json) 中，供 DSH 插件目录使用。演示数据均为虚构，不包含真实用户令牌、会话或文件。

## 功能

- **一次配对，长期使用**：配对票默认 7 天有效、只可兑换一次；凭证只保存哈希，可查看设备并立即撤销。
- **实时对话**：DSH 会话、流式回答、思考/工具过程、审批、模型切换、排队/插话、停止任务。
- **全宽移动对话页**：去掉助手头像列；连续思考/工具步骤可折叠，整轮完成后统一收起为「已完成」。
- **工作区管理**：快速新建会话、选择电脑任意可访问目录登记新工作区、重命名/移除登记、只读预览工作区文件。
- **产物预览**：Markdown、代码高亮、图片、无脚本安全沙箱 HTML、PDF、CSV、Office 只读预览，复用 DSH 已有预览能力。
- **提示词整理**：可选地调用会话当前模型整理输入框草稿，使目标更清楚；不发送对话、不写入会话记录，可随时撤销。
- **随手语音输入**：电脑端 DSH 开启可选语音输入服务后，手机输入框工具栏才显示麦克风。听写沿用电脑端选择的识别服务和语言，将识别文字追加到当前草稿，结束后自动整理提示词并把结果放进输入框；撤销可恢复原始识别文字，整理失败或取消时保留原文继续编辑。电脑端未开启时不会偷偷启用其他第三方识别。麦克风需要 HTTPS（或 localhost）及浏览器权限。
- **自托管远程访问**：Host 只监听回环地址；可使用你自己的 Cloudflare Named Tunnel 和 HTTPS 域名从手机访问，插件不下载、不启动 `cloudflared`。

## 环境要求

- Node.js 22.13 或更新版本。
- DeepSeek Harness `>=0.2.0-rc.1`。打包后的 v0.7.3 核心流程已在 DSH `0.2.0-rc.1` 与 `0.3.0-rc.2` 实测；v0.7.4+ 仅在电脑端提供可选语音服务时显示语音入口。兼容矩阵与可选服务降级见 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。
- 现代手机浏览器；远程访问需要自有域名及独立管理的 Cloudflare Named Tunnel。

## 安装

可在 DSH 插件管理器中从 npm 安装，或执行：

```sh
dsh plugin --profile web add @maplebytes/dsh-mobile-ui@0.7.5
```

把 `web` 换成你的 DSH profile；若使用 npm 打包产物，也可把 `.tgz` 路径传给 `dsh plugin add`。插件管理器提示需要重启时请完整重启 DSH，再启用「手机访问」。pnpm 默认可能延迟选择最近 24 小时发布的版本，尝鲜新版本请指定精确版本号。

## 连接手机

1. 在电脑管理端打开 `http://127.0.0.1:32188/admin`，或点击 DSH 中的「手机访问」。
2. 仅本机使用可不填公开地址。远程访问需在自己的 Cloudflare Named Tunnel 中把 Public Hostname 指向 HTTP `127.0.0.1:32188`，然后在管理端保存对应 HTTPS 源（如 `https://dsh.example.com`）。
3. 生成配对票，用手机打开链接或扫码。配对链接相当于临时密码，不要公开分享。
4. 首次兑换后生成长期设备凭证并保存在 HttpOnly Cookie 中；遗失手机请立即在管理端撤销。

内置离线教程使用 Cloudflare 当前菜单路径：左侧栏 **Networking → Tunnels** → 右上角 **Create Tunnel**，旧版 Zero Trust 路径作为备选提示。Cloudflare 界面与条款可能独立变更。

### 重要安全提示

- 不要把 `32188` 端口暴露到公网，不要把 Cloudflare Token 填进公开地址，不要在公开 issue/截图泄露配对链接、二维码或 Token。
- 流量经你的隧道由 Cloudflare 终止 TLS，对 Cloudflare 并非端到端加密。本插件作者不运营中转服务器、不接收遥测，但数据会经过你自行选择的服务。
- 已配对手机可以读取会话和工作区文件，并在 DSH 权限允许范围内触发操作；只配对你自己控制的设备。
- HTML 预览为无脚本静态沙箱，不执行交互式报告或外部脚本。

对外提供访问前请阅读 [SECURITY.md](SECURITY.md) 与 [PRIVACY.md](PRIVACY.md)。

## 配置

默认数据目录为 `$DSH_HOME/storages/dsh-mobile-ui/`。首次启动时若仅存在私有 v0.7.2 的旧目录，会自动一次性迁移到新目录，保留已配对设备。可设置 `DSH_MOBILE_UI_DATA_DIR` 覆盖目录，兼容旧变量 `DSH_MOBILE_WEB_DATA_DIR`。

插件配置支持 `enabled`、`port`（1024–65535，默认 `32188`）、`publicUrl`、`ticketTtlMs`（1 分钟至 30 天，默认 7 天）。本插件不会要求填写 Cloudflare API Token、模型 API Key 或作者凭据。

## 隐私摘要

`@maplebytes/dsh-mobile-ui` 在你的电脑上运行，不向作者发送遥测。会话、文件和模型数据由 DSH 在本地处理，并仅发送到你为 DSH 和隧道配置的目标。插件自身持久化配置及设备元数据（设备名、凭证哈希、时间戳、可选平台/User-Agent）。语音输入只在点击结束后把录音交给电脑端 DSH 已选的识别服务；语音若使用云端识别可能按音频时长计费，手机不会保存录音。识别文字进入草稿后会自动调用提示词整理，把草稿发给当前模型，可能产生正常模型费用。用途、存储位置、第三方与删除步骤详见 [PRIVACY.md](PRIVACY.md)。

## 开发

```sh
npm ci --ignore-scripts
npm run verify        # 类型检查、干净构建、测试与发行检查
npm run notices       # 依赖变更后重新生成 THIRD_PARTY_NOTICES.md
npm pack --dry-run    # 检查 npm 发行包
```

目录：`src/host/` DSH 插件与回环网关/认证/工作区 API；`src/mobile/` 手机 PWA；`src/client/` 桌面入口；`src/contracts/` 共享类型；`test/` 测试；`docs/` 插件详情页与截图。

## 许可与归属

本项目代码及原创文档采用 [MIT License](LICENSE)，Copyright (c) 2026 @maplebytes/dsh-mobile-ui。运行时第三方依赖、PDF.js 字体/CMap 与受启发的上游项目保留各自许可，全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)，来源记录见 [docs/PROVENANCE.md](docs/PROVENANCE.md)。

MIT 仅授予代码版权许可，不授予使用他人商标或冒充官方的权利。DeepSeek、Cloudflare 名称仅用于说明兼容性或独立第三方服务。
