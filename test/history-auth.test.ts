import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuthError, AuthService } from '../src/host/auth.ts'
import { normalizeHistoryPage, oldestEventSeq } from '../src/host/timeline.ts'
import { prependHistory } from '../src/mobile/api.ts'
import { renderAdminPage } from '../src/host/admin-page.ts'

const DAY = 86_400_000

test('one pairing ticket binds exactly one device even under concurrent redemption and across restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dshmw-bind-'))
  try {
    const auth = new AuthService(dir)
    const ticket = auth.issueTicket(7 * DAY, 'https://dsh.example.com', 32188)
    const attempts = await Promise.allSettled(Array.from({ length: 24 }, (_, i) => Promise.resolve().then(() => auth.redeemTicket(ticket.ticket, { name: `phone-${i}`, platform: 'iOS' }))))
    const accepted = attempts.filter((x): x is PromiseFulfilledResult<ReturnType<AuthService['redeemTicket']>> => x.status === 'fulfilled')
    assert.equal(accepted.length, 1)
    assert.equal(attempts.filter((x) => x.status === 'rejected').length, 23)
    assert.ok(attempts.filter((x) => x.status === 'rejected').every((x: any) => x.reason instanceof AuthError))
    const devices = auth.listDevices()
    assert.equal(devices.length, 1)
    assert.equal(devices[0]!.id, accepted[0]!.value.device.id)
    assert.ok(devices[0]!.pairedByTicketId)
    assert.equal(auth.authenticate(accepted[0]!.value.token).device.id, devices[0]!.id)
    assert.throws(() => auth.redeemTicket(ticket.ticket), AuthError)
    const restarted = new AuthService(dir)
    assert.equal(restarted.listDevices().length, 1)
    assert.equal(restarted.listDevices()[0]!.pairedByTicketId, devices[0]!.pairedByTicketId)
    assert.equal(restarted.authenticate(accepted[0]!.value.token).device.id, devices[0]!.id)
    assert.throws(() => restarted.redeemTicket(ticket.ticket), AuthError)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('each newly issued ticket creates an independent device credential and invalidates the previous unredeemed ticket', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dshmw-bind-'))
  try {
    const auth = new AuthService(dir)
    const first = auth.issueTicket(7 * DAY, '', 32188)
    const second = auth.issueTicket(7 * DAY, '', 32188)
    assert.throws(() => auth.redeemTicket(first.ticket), AuthError)
    const a = auth.redeemTicket(second.ticket, { name: 'phone A' })
    const third = auth.issueTicket(7 * DAY, '', 32188)
    const b = auth.redeemTicket(third.ticket, { name: 'phone B' })
    assert.notEqual(a.device.id, b.device.id)
    assert.notEqual(a.token, b.token)
    assert.notEqual(a.device.pairedByTicketId, b.device.pairedByTicketId)
    auth.revokeDevice(a.device.id)
    assert.throws(() => auth.authenticate(a.token), AuthError)
    assert.equal(auth.authenticate(b.token).device.id, b.device.id)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('older history pages project into stable timeline items with an explicit backward cursor', () => {
  const records = [
    { type: 'event', event: { type: 'user/message', seq: 41, time: 100, data: { id: 'old-user', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '较早的问题' }] } } },
    { type: 'event', event: { type: 'assistant/message', seq: 42, time: 101, data: { turn: 1, step: 1, message: { id: 'old-assistant', content: [{ type: 'text', text: '较早的回答' }] } } } },
    { type: 'metadata', notAnEvent: true },
  ]
  assert.equal(oldestEventSeq(records), 41)
  assert.equal(oldestEventSeq([]), undefined)
  const page = normalizeHistoryPage({ records, hasMore: true, cursor: 99 })
  assert.equal(page.hasMore, true)
  assert.equal(page.oldestSeq, 41)
  assert.deepEqual(page.items.map((x) => [x.kind, x.seq, x.text]), [['user', 41, '较早的问题'], ['assistant', 42, '较早的回答']])
})

test('prepending older history keeps live items, ignores duplicates and stops at exhaustion or no progress', () => {
  const base: any = { sessionId: 's1', title: 't', revision: 9, cursor: 100, hasMore: true, oldestSeq: 80, items: [{ id: 'user:80', kind: 'user', text: 'current' }], state: { revision: 9, running: true, queue: [], pending: [] }, artifacts: [] }
  const page = { hasMore: true, oldestSeq: 40, items: [{ id: 'user:40', kind: 'user', text: 'older' } as any, { id: 'user:80', kind: 'user', text: 'duplicate' } as any] }
  const merged = prependHistory(base, page)
  assert.deepEqual(merged.items.map((x) => x.id), ['user:40', 'user:80'])
  assert.equal(merged.items[1]!.text, 'current')
  assert.equal(merged.oldestSeq, 40)
  assert.equal(merged.hasMore, true)
  assert.equal(merged.revision, 9)
  assert.equal(merged.state.running, true)
  const exhausted = prependHistory(merged, { hasMore: false, oldestSeq: 10, items: [{ id: 'user:10', kind: 'user' } as any] })
  assert.equal(exhausted.oldestSeq, 10)
  assert.equal(exhausted.hasMore, false)
  const stalled = prependHistory(exhausted, { hasMore: true, oldestSeq: 10, items: [] })
  assert.equal(stalled.hasMore, false)
})

test('admin page ships an offline Cloudflare custom-domain tutorial for local port 32188', () => {
  const html = renderAdminPage()
  assert.match(html, /Cloudflare 自定义域名接入本地 32188/)
  assert.match(html, /127\.0\.0\.1:32188/)
  assert.match(html, /<strong>Networking → Tunnels<\/strong>/)
  assert.match(html, /<strong>Create Tunnel<\/strong>/)
  assert.match(html, /旧版界面可能在 <strong>Zero Trust → Networks → Tunnels<\/strong>/)
  assert.match(html, /Public Hostname/)
  assert.match(html, /一次性 · 一票一设备/)
  assert.match(html, /每张票只能成功兑换一次/)
  assert.match(html, /window\.addEventListener\('hashchange'/)
  assert.match(html, /id="confirmModal"/)
  assert.match(html, /function askConfirm\(opts\)/)
  assert.doesNotMatch(html, /\bconfirm\(|\balert\(|\bprompt\(/)
  assert.doesNotMatch(html, /<script[^>]+src=/i)
  assert.doesNotMatch(html, /<link[^>]+href="https?:/i)
})
