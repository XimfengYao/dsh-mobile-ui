import test from 'node:test'
import assert from 'node:assert/strict'
import { ArtifactService, kindOf } from '../src/host/artifacts.ts'
import { requestedLineOffset } from '../src/host/artifacts-api.ts'

test('artifact mode preserves rich preview categories', () => {
  assert.equal(kindOf('notes.md').mode, 'markdown')
  assert.equal(kindOf('report.html').mode, 'html')
  assert.equal(kindOf('change.diff').mode, 'diff')
  assert.equal(kindOf('book.xlsx').mode, 'office-pdf')
  assert.equal(kindOf('data.csv').mode, 'csv')
  assert.equal(kindOf('photo.png').mode, 'image')
})

test('text preview line offsets are always 1-based for DSH workspaceFiles.read', () => {
  assert.equal(requestedLineOffset(null), 1)
  assert.equal(requestedLineOffset('0'), 1)
  assert.equal(requestedLineOffset('-9'), 1)
  assert.equal(requestedLineOffset('abc'), 1)
  assert.equal(requestedLineOffset('1'), 1)
  assert.equal(requestedLineOffset('17.9'), 17)
})

test('opaque artifact ids only authorize files recorded in the durable projection', async () => {
  const snapshot = {
    header: { cwd: 'C:/work/demo' },
    records: [{ type: 'event', event: { type: 'deliverables/presented', seq: 7, data: { turn: 2, files: [{ path: 'docs/report.md', description: 'Report' }] } } }],
  }
  const dsh: any = { readSnapshot: async () => snapshot, workspaceChangesService: () => undefined }
  const service = new ArtifactService(dsh)
  const listed = await service.list('session-1')
  assert.equal(listed.length, 1)
  assert.equal(listed[0]!.category, 'markdown')
  assert.equal(listed[0]!.name, 'report.md')
  const authorized = await service.authorize(listed[0]!.id)
  assert.equal(authorized.source, 'presented')
  assert.equal(authorized.seq, 7)
  // A syntactically valid locator invented by a client must not become a file read capability.
  const forged = service.encode({ v: 1, s: 'session-1', source: 'presented', seq: 999, index: 0, p: 'C:/Users/owner/.ssh/id_rsa', display: 'id_rsa' })
  await assert.rejects(() => service.authorize(forged), (e: any) => e.status === 404)
  assert.notEqual(forged, listed[0]!.id)
})
