import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import {
  DEVICE_COOKIE_MAX_AGE,
  type DeviceView,
  type PairingTicketView,
} from '../contracts/protocol.ts'
import { isRecord, randomId, randomToken, readJsonFile, safeEqual, sha256, writeJsonAtomic } from './util.ts'

interface StoredTicket {
  id: string
  hash: string
  createdAt: number
  expiresAt: number
}

interface StoredDevice {
  id: string
  name: string
  tokenHash: string
  createdAt: number
  lastSeenAt: number
  lastRefreshedAt: number
  userAgent?: string
  platform?: string
  pairedByTicketId?: string
  scopes: string[]
}

interface AuthFile {
  version: 1
  ticket?: StoredTicket
  devices: StoredDevice[]
}

export interface RedeemedDevice {
  device: DeviceView
  token: string
  cookie: string
}

export class AuthError extends Error {
  constructor(readonly code: 'invalid_ticket' | 'invalid_credential' | 'revoked', message: string) {
    super(message)
  }
}

/**
 * Pairing tickets are high-entropy, single-use and expire after a configurable TTL.
 * Redeeming one creates a persistent device credential with no fixed expiry. Only
 * hashes are persisted; revoking a device is immediate and observable by event.
 */
export class AuthService extends EventEmitter {
  private state: AuthFile = { version: 1, devices: [] }
  private readonly file: string
  private lastSaved = 0

  constructor(readonly dataDir: string, private readonly now: () => number = Date.now) {
    super()
    this.file = join(dataDir, 'auth.json')
    const loaded = readJsonFile<unknown>(this.file, null)
    if (isRecord(loaded) && Array.isArray(loaded.devices)) {
      this.state = {
        version: 1,
        ticket: isRecord(loaded.ticket) ? loaded.ticket as unknown as StoredTicket : undefined,
        devices: (loaded.devices as unknown[]).filter(isRecord).flatMap((d) => {
          if (typeof d.id !== 'string' || typeof d.tokenHash !== 'string') return []
          return [{
            id: d.id,
            name: typeof d.name === 'string' ? d.name : '设备',
            tokenHash: d.tokenHash,
            createdAt: typeof d.createdAt === 'number' ? d.createdAt : this.now(),
            lastSeenAt: typeof d.lastSeenAt === 'number' ? d.lastSeenAt : this.now(),
            lastRefreshedAt: typeof d.lastRefreshedAt === 'number' ? d.lastRefreshedAt : this.now(),
            userAgent: typeof d.userAgent === 'string' ? d.userAgent : undefined,
            platform: typeof d.platform === 'string' ? d.platform : undefined,
            pairedByTicketId: typeof d.pairedByTicketId === 'string' ? d.pairedByTicketId : undefined,
            scopes: Array.isArray(d.scopes) ? d.scopes.filter((x): x is string => typeof x === 'string') : ['mobile'],
          }]
        }),
      }
    }
  }

  private save(): void {
    writeJsonAtomic(this.file, this.state)
    this.lastSaved = this.now()
  }

  private pruneTicket(): void {
    if (this.state.ticket && this.state.ticket.expiresAt <= this.now()) {
      delete this.state.ticket
      this.save()
    }
  }

  issueTicket(ttlMs: number, publicUrl: string, port: number): PairingTicketView {
    const now = this.now()
    const ticket = randomToken(32)
    const stored: StoredTicket = {
      id: randomId(6),
      hash: sha256(ticket),
      createdAt: now,
      expiresAt: now + ttlMs,
    }
    // Replacing a ticket invalidates the old one.
    this.state.ticket = stored
    this.save()
    const base = publicUrl || `http://127.0.0.1:${port}`
    return { ticket, url: `${base}/#pair=${ticket}`, createdAt: now, expiresAt: stored.expiresAt }
  }

  cancelTicket(): void {
    if (this.state.ticket) {
      delete this.state.ticket
      this.save()
    }
  }

  pendingTicket(): { createdAt: number; expiresAt: number } | undefined {
    this.pruneTicket()
    const t = this.state.ticket
    return t ? { createdAt: t.createdAt, expiresAt: t.expiresAt } : undefined
  }

  redeemTicket(ticket: string, meta: { name?: string; platform?: string; userAgent?: string } = {}): RedeemedDevice {
    if (!ticket || ticket.length > 256) throw new AuthError('invalid_ticket', '配对票无效或已过期')
    this.pruneTicket()
    const stored = this.state.ticket
    if (!stored || !safeEqual(stored.hash, sha256(ticket))) {
      throw new AuthError('invalid_ticket', '配对票无效、已使用或已过期')
    }
    const now = this.now()
    const deviceId = randomId(8)
    const secret = randomToken(32)
    const token = `v1.${deviceId}.${secret}`
    const userAgent = (meta.userAgent ?? '').slice(0, 500)
    const device: StoredDevice = {
      id: deviceId,
      name: (meta.name?.trim() || guessDeviceName(userAgent) || '移动设备').slice(0, 80),
      tokenHash: sha256(token),
      createdAt: now,
      lastSeenAt: now,
      lastRefreshedAt: now,
      userAgent,
      platform: meta.platform?.slice(0, 80),
      pairedByTicketId: stored.id,
      scopes: ['mobile'],
    }
    // Delete ticket before creating the device: no code path can spend it twice.
    delete this.state.ticket
    this.state.devices.push(device)
    this.save()
    return { device: this.view(device), token, cookie: token }
  }

  authenticate(token: string | undefined): { device: DeviceView; refreshCookie: boolean } {
    if (!token || token.length > 256) throw new AuthError('invalid_credential', '未配对或凭据无效')
    const hash = sha256(token)
    const found = this.state.devices.find((d) => safeEqual(d.tokenHash, hash))
    if (!found) throw new AuthError('invalid_credential', '未配对或凭据无效')
    const now = this.now()
    found.lastSeenAt = now
    let refreshCookie = false
    if (now - found.lastRefreshedAt >= 24 * 60 * 60 * 1000) {
      found.lastRefreshedAt = now
      refreshCookie = true
    }
    if (now - this.lastSaved >= 60_000) this.save()
    return { device: this.view(found), refreshCookie }
  }

  listDevices(): DeviceView[] {
    return this.state.devices.slice().sort((a, b) => b.createdAt - a.createdAt).map((d) => this.view(d))
  }

  deviceCount(): number {
    return this.state.devices.length
  }

  revokeDevice(id: string | 'all'): number {
    const before = this.state.devices.length
    if (id === 'all') this.state.devices = []
    else this.state.devices = this.state.devices.filter((d) => d.id !== id)
    const removed = before - this.state.devices.length
    if (removed > 0) {
      this.save()
      this.emit('revoked', id)
    }
    return removed
  }

  private view(d: StoredDevice): DeviceView {
    return {
      id: d.id,
      name: d.name,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      lastRefreshedAt: d.lastRefreshedAt,
      userAgent: d.userAgent,
      platform: d.platform,
      pairedByTicketId: d.pairedByTicketId,
    }
  }
}

export function deviceCookieHeader(token: string, secure = true): string {
  const name = secure ? '__Host-dshmw' : 'dshmw'
  const parts = [
    `${name}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${DEVICE_COOKIE_MAX_AGE}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export const SESSION_COOKIE_NAME = '__Host-dshmw'

export function clearCookieHeader(secure = true): string {
  return `${secure ? '__Host-dshmw' : 'dshmw'}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`
}

function guessDeviceName(userAgent: string): string {
  if (/iPhone/i.test(userAgent)) return 'iPhone'
  if (/iPad/i.test(userAgent)) return 'iPad'
  if (/Android/i.test(userAgent)) return 'Android 设备'
  if (/Macintosh/i.test(userAgent)) return 'Mac'
  if (/Windows/i.test(userAgent)) return 'Windows 设备'
  return ''
}
