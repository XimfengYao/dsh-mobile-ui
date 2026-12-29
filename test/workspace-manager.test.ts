import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { listComputerDirectories, DirectoryBrowseError, isFullyQualifiedPath } from '../src/host/directory-browse.ts'
import { DshAdapter, DshError } from '../src/host/dsh.ts'

test('directory chooser lists only folders, marks hidden entries, excludes files and returns usable roots/crumbs', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dshmw-dir-pick-'))
  try {
    mkdirSync(join(root, 'Beta'))
    mkdirSync(join(root, 'alpha'))
    mkdirSync(join(root, '.hidden'))
    writeFileSync(join(root, 'readme.txt'), 'not a folder')
    const listing = await listComputerDirectories(root)
    assert.equal(listing.path, resolve(root))
    assert.ok(listing.entries.some((entry) => entry.name === 'Beta'))
    assert.ok(listing.entries.some((entry) => entry.name === 'alpha'))
    assert.ok(listing.entries.some((entry) => entry.name === '.hidden' && entry.hidden))
    assert.equal(listing.entries.some((entry) => entry.name === 'readme.txt'), false)
    assert.equal(listing.entries[0]!.name, '.hidden')
    assert.ok(listing.roots.length >= 1)
    assert.equal(listing.roots[0]!.path, process.platform === 'win32' ? `${process.env.SystemDrive || 'C:'}\\` : '/')
    assert.equal(listing.crumbs.at(-1)!.path, resolve(root))
    assert.equal(listing.truncated, false)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('directory chooser rejects relative/traversal junk and reports missing paths in Chinese', async () => {
  await assert.rejects(() => listComputerDirectories('../relative'), (e: any) => e instanceof DirectoryBrowseError && e.status === 400 && /绝对目录路径/.test(e.message))
  await assert.rejects(() => listComputerDirectories('relative/folder'), (e: any) => e instanceof DirectoryBrowseError && e.status === 400)
  await assert.rejects(() => listComputerDirectories(''), (e: any) => e instanceof DirectoryBrowseError && e.status === 400)
  const missing = resolve(tmpdir(), `dshmw-missing-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await assert.rejects(() => listComputerDirectories(missing), (e: any) => e instanceof DirectoryBrowseError && e.status === 404 && /不存在/.test(e.message))
  assert.equal(isFullyQualifiedPath('C:\\work', 'win32'), true)
  assert.equal(isFullyQualifiedPath('C:work', 'win32'), false)
  assert.equal(isFullyQualifiedPath('/home/me', 'linux'), true)
})

test('DshAdapter creates, normalizes, renames and deletes workspaces through workspaceController', async () => {
  const calls: any[] = []
  const workspace = { workspaceId: 'ws-1', title: 'Alpha', path: 'C:\\work\\alpha', sessionIds: [] }
  const controller = {
    create: async (request: any) => { calls.push(['create', request]); return { workspace, created: true } },
    rename: async (request: any) => { calls.push(['rename', request]); return { workspace: { ...workspace, title: request.title } } },
    delete: async (request: any) => { calls.push(['delete', request]); return { deleted: true } },
  }
  const adapter = new DshAdapter({ get: (name: string) => name === 'workspaceController' ? controller : undefined })
  const created = await adapter.createWorkspace('C:\\work\\alpha')
  assert.deepEqual(calls[0], ['create', { path: 'C:\\work\\alpha' }])
  assert.deepEqual(created, { workspace: { id: 'ws-1', name: 'Alpha', path: 'C:\\work\\alpha', sessionIds: [], pinned: false, order: undefined }, created: true })
  const renamed = await adapter.renameWorkspace('ws-1', '  Beta 项目  ')
  assert.deepEqual(calls[1], ['rename', { workspaceId: 'ws-1', title: 'Beta 项目' }])
  assert.equal(renamed.name, 'Beta 项目')
  assert.deepEqual(await adapter.deleteWorkspace('ws-1'), { deleted: true })
  assert.deepEqual(calls[2], ['delete', { workspaceId: 'ws-1' }])
  await assert.rejects(() => adapter.createWorkspace('   '), (e: any) => e instanceof DshError && e.status === 400)
  await assert.rejects(() => adapter.renameWorkspace('ws-1', '  '), (e: any) => e instanceof DshError && e.status === 400)
  await assert.rejects(() => adapter.deleteWorkspace(''), (e: any) => e instanceof DshError && e.status === 400)
})

test('DshAdapter surfaces workspace name conflicts as friendly 409 errors and maps directory failures', async () => {
  const conflict = Object.assign(new Error("Workspace name '重复' is already in use"), { code: 'workspace/name-conflict' })
  const controller = { rename: async () => { throw conflict } }
  const adapter = new DshAdapter({ get: (name: string) => name === 'workspaceController' ? controller : undefined })
  await assert.rejects(() => adapter.renameWorkspace('w1', '重复'), (e: any) => e instanceof DshError && e.status === 409 && e.message.includes('已有同名工作区'))
  const missing = resolve(tmpdir(), `dshmw-adapter-missing-${Date.now()}`)
  await assert.rejects(() => adapter.browseDirectories(missing), (e: any) => e instanceof DshError && e.status === 404)
  await assert.rejects(() => adapter.browseDirectories('relative/path'), (e: any) => e instanceof DshError && e.status === 400)
})
