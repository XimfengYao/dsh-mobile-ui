import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import QRCode from 'qrcode'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBase64 } from './crypto-extra.ts'
import {
  API_PREFIX,
  type AdminSettingsView,
  type ApiErrorBody,
  type CapabilitySet,
  type DeviceView,
  type ErrorCode,
  type PairingTicketView,
} from '../contracts/protocol.ts'
import type { AuthService } from './auth.ts'
import { clearCookieHeader, deviceCookieHeader, SESSION_COOKIE_NAME } from './auth.ts'
import type { ConfigStore, MobileWebConfig, RuntimeConfig } from './config.ts'
import { DshAdapter, DshError } from './dsh.ts'
import type { InteractionBridge } from './interactions.ts'
import type { TimelineEngine } from './timeline.ts'
import type { ArtifactService } from './artifacts.ts'
import { isRecord, isLoopbackAddress } from './util.ts'

const VERSION = '0.7.4'
const MAX_JSON_BODY = 256 * 1024
const STATIC_ROOT = resolve(fileURLToPath(new URL('../mobile/', import.meta.url)))
const STATIC_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm',
  '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.otf': 'font/otf', '.icc': 'application/octet-stream',
}

export interface MobileServerHooks {
  /** Called when a session stream or public request is first seen from outside loopback. */
  onExternalSeen?(): void
  /** Domain layer installed incrementally during P0/P1. */
  api?: (req: IncomingMessage, res: ServerResponse, url: URL, auth: AuthService, dsh: DshAdapter) => Promise<boolean>
  adminPage?: () => string
  onStop?(): void
}

interface RequestContext {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  localAdmin: boolean
}

export class MobileWebServer {
  private server?: http.Server
  private readonly startedAt = Date.now()
  private lastExternalSeenAt?: number
  private readonly nonce = randomBase64(18)
  private closed = false

  constructor(
    readonly auth: AuthService,
    readonly configStore: ConfigStore,
    readonly dsh: DshAdapter,
    private readonly hooks: MobileServerHooks = {},
  ) {}

  get running(): boolean {
    return Boolean(this.server?.listening)
  }

  get nonceValue(): string {
    return this.nonce
  }

  /** Domain services attached after construction (timeline normalizer, artifacts). */
  timelineEngine?: TimelineEngine
  artifactService?: ArtifactService
  interactions?: InteractionBridge

  attachApi(handler: NonNullable<MobileServerHooks['api']>): void {
    this.hooks.api = handler
  }

  async start(): Promise<void> {
    if (this.server) return
    const cfg = this.configStore.get()
    const server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        if (!res.headersSent) this.sendError(res, error)
        else res.destroy()
      })
    })
    server.headersTimeout = 30_000
    server.requestTimeout = 0
    server.keepAliveTimeout = 65_000
    await new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException) => {
        server.off('listening', onListening)
        if (error.code === 'EADDRINUSE') reject(new Error(`回环端口 ${cfg.port} 已被占用；请修改 @maplebytes/dsh-mobile-ui 端口并同步 cloudflared ingress。`))
        else reject(error)
      }
      const onListening = () => {
        server.off('error', onError)
        resolve()
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(cfg.port, '127.0.0.1')
    })
    server.on('error', () => undefined)
    this.server = server
  }

  async stop(): Promise<void> {
    this.closed = true
    this.hooks.onStop?.()
    const server = this.server
    this.server = undefined
    if (!server) return
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  private settingsView(): AdminSettingsView {
    const cfg = this.configStore.get()
    return {
      enabled: cfg.enabled,
      port: cfg.port,
      publicUrl: cfg.publicUrl,
      ticketTtlDays: cfg.ticketTtlMs / 86_400_000,
      localUrl: cfg.localUrl,
      running: this.running,
      lastExternalSeenAt: this.lastExternalSeenAt,
      dataDirectory: cfg.dataDir,
    }
  }

  private markExternal(req: IncomingMessage): void {
    if (!isLoopbackAddress(req.socket.remoteAddress)) return
    this.lastExternalSeenAt = Date.now()
    this.hooks.onExternalSeen?.()
  }

  private isLocalAdminHost(req: IncomingMessage): boolean {
    if (!isLoopbackAddress(req.socket.remoteAddress)) return false
    const cfg = this.configStore.get()
    const host = String(req.headers.host ?? '').toLowerCase()
    return host === `127.0.0.1:${cfg.port}` || host === `localhost:${cfg.port}` || host === `[::1]:${cfg.port}`
  }

  private isAllowedPublicHost(req: IncomingMessage): boolean {
    const cfg = this.configStore.get()
    const host = String(req.headers.host ?? '').toLowerCase()
    const local = host === `127.0.0.1:${cfg.port}` || host === `localhost:${cfg.port}` || host === `[::1]:${cfg.port}`
    if (local) return true
    if (cfg.publicUrl) {
      try { return new URL(cfg.publicUrl).host.toLowerCase() === host } catch { return false }
    }
    return false
  }

  private applyBaseHeaders(res: ServerResponse): void {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }

  private sendJson(res: ServerResponse, status: number, body: unknown, extra: Record<string, string | string[]> = {}): void {
    if (res.writableEnded) return
    const data = JSON.stringify(body)
    res.statusCode = status
    this.applyBaseHeaders(res)
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    for (const [key, value] of Object.entries(extra)) res.setHeader(key, value)
    res.end(data)
  }

  sendError(res: ServerResponse, error: unknown): void {
    if (error instanceof HttpError) {
      this.sendJson(res, error.status, { error: { code: error.code, message: error.message, ...(error.retryable ? { retryable: true } : {}) } } satisfies ApiErrorBody)
      return
    }
    if (error instanceof DshError) {
      const status = error.status >= 400 && error.status < 600 ? error.status : 502
      const code: ErrorCode = error.code === 'session/not-found' || error.code === 'not-found' ? 'not_found' : error.code === 'unavailable' ? 'unavailable' : error.code === 'bad-request' ? 'bad_request' : error.code === 'forbidden' ? 'forbidden' : 'internal'
      this.sendJson(res, status, { error: { code, message: error.message } } satisfies ApiErrorBody)
      return
    }
    const message = error instanceof Error ? error.message : String(error)
    this.sendJson(res, 500, { error: { code: 'internal', message: message || '内部错误' } } satisfies ApiErrorBody)
  }

  private tokenFromRequest(req: IncomingMessage): string | undefined {
    const raw = req.headers.cookie ?? ''
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=')
      if (idx < 0) continue
      const name = part.slice(0, idx).trim()
      if (name === SESSION_COOKIE_NAME || name === 'dshmw') return decodeURIComponent(part.slice(idx + 1).trim())
    }
    return undefined
  }

  private cookieSecure(): boolean {
    const publicUrl = this.configStore.get().publicUrl
    return Boolean(publicUrl && new URL(publicUrl).protocol === 'https:')
  }

  private authenticate(req: IncomingMessage, res?: ServerResponse): DeviceView {
    let result
    try {
      result = this.auth.authenticate(this.tokenFromRequest(req))
    } catch {
      throw new HttpError(401, 'unauthorized', '请先完成设备配对')
    }
    if (res && result.refreshCookie) {
      res.setHeader('Set-Cookie', deviceCookieHeader(this.tokenFromRequest(req)!, this.cookieSecure()))
    }
    return result.device
  }

  private assertAdminMutation(req: IncomingMessage): void {
    if (req.method === 'GET' || req.method === 'HEAD') return
    const header = String(req.headers['x-dsh-mobile-admin'] ?? '')
    if (header !== '1') throw new HttpError(403, 'forbidden', '管理请求缺少本地校验头')
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    if (origin) {
      const cfg = this.configStore.get()
      if (origin !== cfg.localUrl) throw new HttpError(403, 'forbidden', '管理请求来源不受信任')
    }
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (this.closed) return
    const cfg = this.configStore.get()
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `127.0.0.1:${cfg.port}`}`)
    const localAdmin = this.isLocalAdminHost(req)
    if (url.pathname === '/healthz') {
      this.sendJson(res, 200, { ok: true, name: '@maplebytes/dsh-mobile-ui', version: VERSION, uptimeMs: Date.now() - this.startedAt })
      return
    }
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
      if (!localAdmin) { this.sendJson(res, 404, { error: { code: 'not_found', message: 'Not found' } }); return }
      await this.handleAdmin(req, res, url)
      return
    }
    if (url.pathname.startsWith('/admin-api/')) {
      if (!localAdmin) { this.sendJson(res, 404, { error: { code: 'not_found', message: 'Not found' } }); return }
      await this.handleAdminApi(req, res, url)
      return
    }
    if (!this.isAllowedPublicHost(req)) {
      this.sendJson(res, 421, { error: { code: 'forbidden', message: '请求的 Host 未在 @maplebytes/dsh-mobile-ui 中配置' } })
      return
    }
    if (cfg.publicUrl && !localAdmin) this.markExternal(req)
    if ((req.method === 'GET' || req.method === 'HEAD') && this.serveStatic(url.pathname, res)) return
    if (url.pathname === '/api/v1/auth/redeem' && req.method === 'POST') {
      await this.handleRedeem(req, res)
      return
    }
    if (url.pathname === '/api/v1/auth/logout' && req.method === 'POST') {
      let device: DeviceView | undefined
      try { device = this.authenticate(req) } catch { device = undefined }
      if (device) this.auth.revokeDevice(device.id)
      this.sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookieHeader(this.cookieSecure()) })
      return
    }
    if (url.pathname === `${API_PREFIX}/auth/session` && req.method === 'GET') {
      const device = this.authenticate(req, res)
      const meta = this.meta(true)
      this.sendJson(res, 200, { authenticated: true, device, meta })
      return
    }
    if (url.pathname.startsWith(`${API_PREFIX}/`)) {
      this.authenticate(req, res)
      if (this.hooks.api && await this.hooks.api(req, res, url, this.auth, this.dsh)) return
      this.sendJson(res, 404, { error: { code: 'not_found', message: '接口不存在' } })
      return
    }
    this.sendJson(res, 404, { error: { code: 'not_found', message: '资源不存在' } })
  }

  meta(authenticated: boolean): { service: string; version: string; authenticated: boolean; capabilities: CapabilitySet; config: Partial<RuntimeConfig> } {
    return {
      service: '@maplebytes/dsh-mobile-ui',
      version: VERSION,
      authenticated,
      capabilities: {
        protocol: 1,
        host: this.dsh.capabilities(),
        preview: { text: true, markdown: true, image: true, pdf: false, office: this.dsh.has('officeKit') },
      },
      config: { publicUrl: this.configStore.get().publicUrl, localUrl: this.configStore.get().localUrl },
    }
  }

  private async readBody(req: IncomingMessage, limit = MAX_JSON_BODY): Promise<Buffer> {
    const declared = Number(req.headers['content-length'] ?? '0')
    if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'too_large', '请求体过大')
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
      total += buf.length
      if (total > limit) throw new HttpError(413, 'too_large', '请求体过大')
      chunks.push(buf)
    }
    return Buffer.concat(chunks)
  }

  private async readJson(req: IncomingMessage, limit = MAX_JSON_BODY): Promise<Record<string, unknown>> {
    const buf = await this.readBody(req, limit)
    if (!buf.length) return {}
    try {
      const value = JSON.parse(buf.toString('utf8')) as unknown
      if (!isRecord(value)) throw new Error('object required')
      return value
    } catch {
      throw new HttpError(400, 'bad_request', '请求体不是有效的 JSON 对象')
    }
  }

  /** Used by static asset and API handlers to reuse bounded body reading. */
  async jsonBody(req: IncomingMessage, limit?: number): Promise<Record<string, unknown>> {
    return this.readJson(req, limit)
  }

  async sendBinary(res: ServerResponse, status: number, contentType: string, body: Uint8Array | Buffer, headers: Record<string, string> = {}): Promise<void> {
    if (res.writableEnded) return
    res.statusCode = status
    this.applyBaseHeaders(res)
    res.setHeader('Content-Type', contentType)
    res.setHeader('Cache-Control', 'no-store')
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
    res.end(Buffer.isBuffer(body) ? body : Buffer.from(body))
  }

  json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void {
    this.sendJson(res, status, body, headers)
  }

  private async handleRedeem(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await this.readJson(req, 16 * 1024)
    const ticket = typeof body.ticket === 'string' ? body.ticket.trim() : ''
    let redeemed
    try {
      redeemed = this.auth.redeemTicket(ticket, {
        name: typeof body.name === 'string' ? body.name : undefined,
        platform: typeof body.platform === 'string' ? body.platform : undefined,
        userAgent: req.headers['user-agent'],
      })
    } catch {
      throw new HttpError(401, 'unauthorized', '配对票无效、已使用或已过期，请在电脑上重新生成')
    }
    const secure = this.cookieSecure()
    this.sendJson(res, 200, { ok: true, device: redeemed.device }, { 'Set-Cookie': deviceCookieHeader(redeemed.cookie, secure) })
  }

  private serveStatic(pathname: string, res: ServerResponse): boolean {
    let relative: string
    try { relative = decodeURIComponent(pathname) } catch { return false }
    if (relative === '/') relative = '/index.html'
    if (!['/index.html', '/manifest.webmanifest', '/sw.js'].includes(relative) && !relative.startsWith('/assets/')) return false
    const candidate = resolve(STATIC_ROOT, `.${normalize(relative)}`)
    if (candidate !== STATIC_ROOT && !candidate.startsWith(STATIC_ROOT + sep)) return false
    if (!existsSync(candidate)) return false
    const stat = statSync(candidate)
    if (!stat.isFile()) return false
    const ext = extname(candidate).toLowerCase()
    const body = readFileSync(candidate)
    const headers: Record<string, string> = {
      'Content-Type': STATIC_TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': relative === '/index.html' || relative === '/sw.js' ? 'no-cache' : 'public, max-age=0, must-revalidate',
    }
    if (relative === '/index.html') {
      headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    }
    this.applyBaseHeaders(res)
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
    res.statusCode = 200
    res.end(body)
    return true
  }

  private async handleAdmin(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (req.method !== 'GET') { this.sendJson(res, 405, { error: { code: 'bad_request', message: 'Method not allowed' } }); return }
    const html = this.hooks.adminPage?.() ?? fallbackAdminPage()
    res.statusCode = 200
    this.applyBaseHeaders(res)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    // The mobile pairing console is also embedded in DSH Desktop's right
    // sidebar. Only the local DSH renderer origins may frame this loopback-only
    // page; public HTTPS responses still forbid framing entirely.
    res.removeHeader('X-Frame-Options')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self' http://127.0.0.1:* http://localhost:* dsh-app: dsh-desktop:; base-uri 'none'")
    res.end(html)
  }

  private async handleAdminApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    try {
      this.assertAdminMutation(req)
      const path = url.pathname.slice('/admin-api'.length)
      if (path === '/bootstrap' && req.method === 'GET') {
        this.sendJson(res, 200, { settings: this.settingsView(), devices: this.auth.listDevices(), pendingTicket: this.auth.pendingTicket(), diagnostics: this.diagnostics() })
        return
      }
      if (path === '/settings' && req.method === 'PATCH') {
        const body = await this.readJson(req)
        const patch: Partial<MobileWebConfig> = {}
        if (typeof body.publicUrl === 'string') patch.publicUrl = body.publicUrl
        if (typeof body.enabled === 'boolean') patch.enabled = body.enabled
        if (typeof body.ticketTtlDays === 'number' && Number.isFinite(body.ticketTtlDays)) patch.ticketTtlMs = Math.round(body.ticketTtlDays * 86_400_000)
        if (Array.isArray(body.workspaceAllowlist)) patch.workspaceAllowlist = body.workspaceAllowlist.filter((x): x is string => typeof x === 'string')
        const cfg = this.configStore.update(patch)
        this.sendJson(res, 200, { settings: this.settingsView(), restartRequired: cfg.port !== this.configStore.get().port })
        return
      }
      if (path === '/ticket' && req.method === 'POST') {
        const cfg = this.configStore.get()
        const ticket: PairingTicketView = this.auth.issueTicket(cfg.ticketTtlMs, cfg.publicUrl, cfg.port)
        this.sendJson(res, 200, { ticket })
        return
      }
      if (path === '/qr' && req.method === 'GET') {
        const target = url.searchParams.get('url') ?? ''
        if (!target || target.length > 2048) throw new HttpError(400, 'bad_request', '缺少二维码内容')
        const svg = await QRCode.toString(target, { type: 'svg', margin: 0, width: 176, errorCorrectionLevel: 'M' })
        this.sendJson(res, 200, { svg })
        return
      }
      if (path === '/ticket' && req.method === 'DELETE') {
        this.auth.cancelTicket()
        this.sendJson(res, 200, { ok: true })
        return
      }
      if (path === '/devices' && req.method === 'GET') {
        this.sendJson(res, 200, { devices: this.auth.listDevices() })
        return
      }
      const revokeMatch = /^\/devices\/([^/]+)$/.exec(path)
      if (revokeMatch && req.method === 'DELETE') {
        const removed = this.auth.revokeDevice(decodeURIComponent(revokeMatch[1]!))
        this.sendJson(res, 200, { ok: true, removed })
        return
      }
      if (path === '/devices' && req.method === 'DELETE') {
        this.sendJson(res, 200, { ok: true, removed: this.auth.revokeDevice('all') })
        return
      }
      if (path === '/diagnostics' && req.method === 'GET') {
        this.sendJson(res, 200, { diagnostics: this.diagnostics() })
        return
      }
      if (path === '/diagnostics/follow' && req.method === 'GET') {
        const sessionId = url.searchParams.get('sessionId') ?? ''
        if (!sessionId) throw new HttpError(400, 'bad_request', '缺少 sessionId')
        const frames = await this.dsh.captureFollow(sessionId, Number(url.searchParams.get('frames') ?? '4'), 1200)
        this.sendJson(res, 200, { frames })
        return
      }
      this.sendJson(res, 404, { error: { code: 'not_found', message: '管理接口不存在' } })
    } catch (error) {
      this.sendError(res, error)
    }
  }

  private diagnostics(): Record<string, unknown> {
    const cfg = this.configStore.get()
    let publicHost = ''
    try { publicHost = cfg.publicUrl ? new URL(cfg.publicUrl).host : '' } catch { /* ignore */ }
    return {
      version: VERSION,
      node: process.version,
      platform: process.platform,
      pid: process.pid,
      services: this.dsh.capabilities(),
      listening: this.running,
      publicHost,
      dataDir: cfg.dataDir,
      adminNonce: this.nonce,
    }
  }
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode, message: string, readonly retryable = false) {
    super(message)
  }
}

function fallbackAdminPage(): string {
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>@maplebytes/dsh-mobile-ui</title><body><h1>@maplebytes/dsh-mobile-ui</h1><p>管理页面正在构建中。</p></body></html>'
}
