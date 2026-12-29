import { join } from 'node:path'
import { DEFAULT_PORT, TICKET_TTL_MS } from '../contracts/protocol.ts'
import { dataDirectory, normalizeBaseUrl, readJsonFile, writeJsonAtomic } from './util.ts'

export interface MobileWebConfig {
  enabled: boolean
  port: number
  publicUrl: string
  ticketTtlMs: number
  /** Workspaces visible to paired phones. Empty means all. */
  workspaceAllowlist: string[]
}

const DEFAULTS: MobileWebConfig = {
  enabled: true,
  port: DEFAULT_PORT,
  publicUrl: '',
  ticketTtlMs: TICKET_TTL_MS,
  workspaceAllowlist: [],
}

export interface RuntimeConfig extends MobileWebConfig {
  dataDir: string
  localUrl: string
}

export class ConfigStore {
  readonly dataDir: string
  readonly file: string
  private value: MobileWebConfig

  constructor(env: NodeJS.ProcessEnv = process.env, rawPluginConfig: Record<string, unknown> = {}) {
    this.dataDir = dataDirectory(env)
    this.file = join(this.dataDir, 'config.json')
    const saved = readJsonFile<Partial<MobileWebConfig>>(this.file, {})
    const fromPlugin: Partial<MobileWebConfig> = {}
    if (typeof rawPluginConfig.port === 'number') fromPlugin.port = rawPluginConfig.port
    if (typeof rawPluginConfig.publicUrl === 'string') fromPlugin.publicUrl = rawPluginConfig.publicUrl
    if (typeof rawPluginConfig.enabled === 'boolean') fromPlugin.enabled = rawPluginConfig.enabled
    if (typeof rawPluginConfig.ticketTtlMs === 'number') fromPlugin.ticketTtlMs = rawPluginConfig.ticketTtlMs
    if (Array.isArray(rawPluginConfig.workspaceAllowlist)) {
      fromPlugin.workspaceAllowlist = rawPluginConfig.workspaceAllowlist.filter((x): x is string => typeof x === 'string')
    }
    this.value = this.sanitize({ ...DEFAULTS, ...fromPlugin, ...saved })
  }

  private sanitize(input: MobileWebConfig): MobileWebConfig {
    const port = Number.isInteger(input.port) && input.port >= 1024 && input.port <= 65535 ? input.port : DEFAULT_PORT
    const ttl = Number.isFinite(input.ticketTtlMs)
      ? Math.min(Math.max(input.ticketTtlMs, 60_000), 30 * 24 * 60 * 60 * 1000)
      : TICKET_TTL_MS
    let publicUrl = normalizeBaseUrl(input.publicUrl ?? '')
    if (publicUrl) {
      try {
        const parsed = new URL(publicUrl)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') publicUrl = ''
        else publicUrl = parsed.origin
      } catch { publicUrl = '' }
    }
    return {
      enabled: input.enabled !== false,
      port,
      publicUrl,
      ticketTtlMs: ttl,
      workspaceAllowlist: Array.from(new Set((input.workspaceAllowlist ?? []).filter(Boolean))),
    }
  }

  get(): RuntimeConfig {
    return {
      ...this.value,
      dataDir: this.dataDir,
      localUrl: `http://127.0.0.1:${this.value.port}`,
    }
  }

  update(patch: Partial<MobileWebConfig>): RuntimeConfig {
    this.value = this.sanitize({ ...this.value, ...patch })
    writeJsonAtomic(this.file, this.value)
    return this.get()
  }
}
