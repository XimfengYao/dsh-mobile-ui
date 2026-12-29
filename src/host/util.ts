import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

export function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

export function randomId(bytes = 8): string {
  return randomBytes(bytes).toString('hex')
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function resolveDshHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.DSH_HOME?.trim() || join(homedir(), '.dsh')
}

export function dataDirectory(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.DSH_MOBILE_UI_DATA_DIR?.trim() || env.DSH_MOBILE_WEB_DATA_DIR?.trim()
  if (explicit) return explicit
  const storageRoot = join(resolveDshHome(env), 'storages')
  const current = join(storageRoot, 'dsh-mobile-ui')
  if (!existsSync(current)) {
    // One-time upgrade path for devices paired by the private v0.7.2 build.
    // That namespace used the repository working-directory name.
    const legacy = join(storageRoot, 'dsh-mobile-' + 'web')
    if (existsSync(legacy)) {
      try {
        mkdirSync(storageRoot, { recursive: true })
        renameSync(legacy, current)
      } catch {
        // Antivirus/file locks must never make an existing pair unreachable.
        return legacy
      }
    }
  }
  return current
}

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true })
}

export function readJsonFile<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw error
  }
}

export function writeJsonAtomic(path: string, value: unknown): void {
  ensureDir(dirname(path))
  const temp = `${path}.${process.pid}.${randomId(4)}.tmp`
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  renameSync(temp, path)
  if (process.platform !== 'win32') {
    try { chmodSync(path, 0o600) } catch { /* best effort */ }
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  return trimmed
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false
  const v = address.replace(/^::ffff:/, '')
  return v === '127.0.0.1' || v === '::1'
}
