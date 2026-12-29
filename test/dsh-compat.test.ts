import test from 'node:test'
import assert from 'node:assert/strict'
import { DshAdapter, DshError } from '../src/host/dsh.ts'

test('DSH 0.2.x model catalog falls back to sessionController.modelCatalog()', async () => {
  let calls = 0
  const legacy = {
    modelCatalog: async () => {
      calls++
      return {
        default: { provider: 'legacy-p', model: 'legacy-m', reasoningEffort: 'high' },
        groups: [{ id: 'legacy-p', name: 'Legacy Provider', models: [{ id: 'legacy-m', name: 'Legacy Model', reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } }] }],
        failures: [{ id: 'other', name: 'Other', message: 'no credential' }],
      }
    },
  }
  const legacyAdapter = new DshAdapter({ get: (name: string) => name === 'sessionController' ? legacy : undefined })
  const catalog = await legacyAdapter.modelCatalog()
  assert.equal(calls, 1)
  assert.deepEqual(catalog.default, { provider: 'legacy-p', model: 'legacy-m', reasoningEffort: 'high' })
  assert.equal(catalog.groups[0]!.models[0]!.name, 'Legacy Model')
  assert.equal(catalog.groups[0]!.models[0]!.reasoningEfforts?.[0]?.id, 'high')
  assert.equal(catalog.failures[0]!.message, 'no credential')

  // DSH 0.3's controller wins when both APIs are present.
  let modernCalls = 0
  const modern = { catalog: async () => { modernCalls++; return { default: { provider: 'new', model: 'm' }, groups: [], failures: [] } } }
  const both = new DshAdapter({ get: (name: string) => name === 'modelController' ? modern : name === 'sessionController' ? legacy : undefined })
  assert.equal((await both.modelCatalog()).default?.provider, 'new')
  assert.equal(modernCalls, 1)
  assert.equal(calls, 1)

  const none = new DshAdapter({ get: () => undefined })
  await assert.rejects(() => none.modelCatalog(), (e: any) => e instanceof DshError && e.status === 503 && e.code === 'unavailable')
})

test('DSH 0.2.x workspace files derive a legacy scope from the durable session cwd', async () => {
  const calls: any[] = []
  const root = 'C:\\work\\legacy'
  const scope = { sessionId: 's-1', workspaceRoot: root }
  const wf = {
    list: async (received: any, path: string) => { calls.push(['list', received, path]); return { path: '.', entries: [] } },
    stat: async (received: any, path: string) => { calls.push(['stat', received, path]); return { absolutePath: path, version: 'v1', bytes: 19 } },
    read: async (received: any, path: string, range: any) => { calls.push(['read', received, path, range]); return { absolutePath: path, version: 'v1', offset: 1, text: 'hello legacy', lines: 1, eof: true } },
  }
  const controller = { list: async () => ({ items: [{ sessionId: 's-1', cwd: root }] }) }
  const ctx = { get: (name: string) => name === 'workspaceFiles' ? wf : name === 'sessionController' ? controller : undefined }
  const adapter = new DshAdapter(ctx)
  assert.deepEqual(await adapter.listFiles('s-1'), { path: '.', entries: [] })
  const read = await adapter.readWorkspaceText('s-1', 'README.md')
  assert.equal(read.text, 'hello legacy')
  assert.equal(read.bytes, 19)
  assert.deepEqual(calls[0], ['list', scope, '.'])
  assert.deepEqual(calls[1], ['stat', scope, root + '\\README.md'])
  assert.deepEqual(calls[2].slice(0, 3), ['read', scope, root + '\\README.md'])

  // DSH 0.3 continues to use the asynchronous scopeOf() lookup.
  let modern = 0
  const wfModern = { scopeOf: async (id: string) => { modern++; return { sessionId: id, workspaceRoot: root } }, list: async (received: any) => ({ path: '.', scope: received }) }
  const modernAdapter = new DshAdapter({ get: (name: string) => name === 'workspaceFiles' ? wfModern : undefined })
  assert.deepEqual(await modernAdapter.listFiles('s-2'), { path: '.', scope: { sessionId: 's-2', workspaceRoot: root } })
  assert.equal(modern, 1)
  await assert.rejects(() => adapter.listFiles('missing-session'), (e: any) => e instanceof DshError && e.status === 404)
})
