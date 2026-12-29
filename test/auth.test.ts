import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuthError, AuthService, deviceCookieHeader } from '../src/host/auth.ts'

const DAY = 86_400_000
function fresh() {
  const dir = mkdtempSync(join(tmpdir(), 'dshmw-auth-'))
  let now = 1_800_000_000_000
  const auth = new AuthService(dir, () => now)
  return { dir, get now() { return now }, advance(ms: number) { now += ms }, auth, reopen() { return new AuthService(dir, () => now) }, cleanup() { rmSync(dir, { recursive: true, force: true }) } }
}

test('pairing ticket is single-use, eight bytes short of forever is still seven days', () => {
  const t = fresh()
  try {
    const ticket = t.auth.issueTicket(7 * DAY, 'https://dsh.example.com', 32188)
    assert.equal(ticket.expiresAt - ticket.createdAt, 7 * DAY)
    assert.equal(ticket.url, `https://dsh.example.com/#pair=${ticket.ticket}`)
    const redeemed = t.auth.redeemTicket(ticket.ticket, { platform: 'iOS', userAgent: 'iPhone' })
    assert.equal(redeemed.device.name, 'iPhone')
    assert.match(redeemed.token, /^v1\.[0-9a-f]{16}\./)
    assert.throws(() => t.auth.redeemTicket(ticket.ticket), AuthError)
    assert.equal(t.auth.listDevices().length, 1)
  } finally { t.cleanup() }
})

test('unredeemed ticket expires after seven days; regenerating invalidates previous', () => {
  const t = fresh()
  try {
    const first = t.auth.issueTicket(7 * DAY, '', 32188)
    const second = t.auth.issueTicket(7 * DAY, '', 32188)
    assert.throws(() => t.auth.redeemTicket(first.ticket), AuthError)
    t.advance(7 * DAY + 1)
    assert.throws(() => t.auth.redeemTicket(second.ticket), AuthError)
  } finally { t.cleanup() }
})

test('redeemed device persists across restart and has no fixed expiry; revocation is immediate', () => {
  const t = fresh()
  try {
    const ticket = t.auth.issueTicket(7 * DAY, '', 32188)
    const { token, device } = t.auth.redeemTicket(ticket.ticket)
    t.advance(365 * DAY)
    const reopened = t.reopen()
    const session = reopened.authenticate(token)
    assert.equal(session.device.id, device.id)
    assert.equal(session.refreshCookie, true)
    reopened.revokeDevice(device.id)
    assert.throws(() => reopened.authenticate(token), AuthError)
    assert.equal(reopened.listDevices().length, 0)
  } finally { t.cleanup() }
})

test('cookie is host-only, httponly, strict and secure only on HTTPS', () => {
  assert.match(deviceCookieHeader('secret', true), /^__Host-dshmw=secret; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/)
  const local = deviceCookieHeader('secret', false)
  assert.match(local, /^dshmw=secret;/)
  assert.doesNotMatch(local, /Secure/)
})

test('multiple devices are independent and revoke-all signs every device out', () => {
  const t = fresh()
  try {
    const tokens = [1, 2, 3].map(() => t.auth.redeemTicket(t.auth.issueTicket(7 * DAY, '', 32188).ticket).token)
    t.auth.revokeDevice(t.auth.listDevices()[1]!.id)
    assert.equal(t.auth.listDevices().length, 2)
    assert.equal(t.auth.revokeDevice('all'), 2)
    for (const token of tokens) assert.throws(() => t.auth.authenticate(token), AuthError)
  } finally { t.cleanup() }
})
