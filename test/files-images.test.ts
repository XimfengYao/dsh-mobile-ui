import test from 'node:test'
import assert from 'node:assert/strict'
import { TimelineReducer, timelineImages } from '../src/host/timeline.ts'
import { normalizeWorkspaceRelativePath } from '../src/host/dsh.ts'
import { workspaceFileInfo } from '../src/contracts/file-kinds.ts'

const ref = { attachmentId: 'sha256:abc123.png', mediaType: 'image/png', bytes: 2048, width: 640, height: 480, name: 'screenshot.png' }

test('desktop user image attachments survive the timeline projection without losing metadata', () => {
  const reducer = new TimelineReducer()
  reducer.handleEvent({ type: 'user/message', seq: 7, time: 100, data: { id: 'm-img', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '请看这张图' }, { type: 'image', attachment: ref }] } })
  const item = reducer.items.find((x) => x.kind === 'user')
  assert.ok(item)
  assert.equal(item.text, '请看这张图\n[图片]')
  assert.deepEqual(item.images, [ref])
})

test('image-only user messages are kept and malformed attachment references are rejected', () => {
  const reducer = new TimelineReducer()
  reducer.handleEvent({ type: 'user/message', seq: 1, time: 1, data: { id: 'm', role: 'user', source: { kind: 'user' }, content: [{ type: 'image', attachment: { ...ref, bytes: 0 } }, { type: 'image', attachment: { ...ref, attachmentId: '../escape' } }, { type: 'image', attachment: ref }] } })
  assert.equal(reducer.items.length, 1)
  assert.equal(reducer.items[0]!.images?.length, 1)
  assert.equal(timelineImages([{ type: 'image', attachment: { ...ref, originalDimensions: { width: 1280, height: 960 } } }])[0]!.originalDimensions?.width, 1280)
})

test('tool result images are exposed on the tool timeline item', () => {
  const reducer = new TimelineReducer()
  reducer.handleEvent({ type: 'tool/call', seq: 1, time: 1, data: { callId: 'c1', name: 'read', arguments: '{}' } })
  reducer.handleEvent({ type: 'tool/result', seq: 2, time: 2, data: { message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'image', attachment: ref }] } } })
  assert.deepEqual(reducer.items[0]!.images, [ref])
})

test('workspace preview paths accept normalized workspace files and reject traversal or absolute paths', () => {
  assert.equal(normalizeWorkspaceRelativePath('src\\host\\api.ts'), 'src/host/api.ts')
  assert.equal(normalizeWorkspaceRelativePath('./README.md'), 'README.md')
  for (const bad of ['', '.', '..', '../secret.txt', 'a/../../secret.txt', '/etc/passwd', 'C:\\Windows\\win.ini', 'C:/Windows/win.ini', 'a\0b']) assert.throws(() => normalizeWorkspaceRelativePath(bad), bad)
})

test('workspace preview classifies safe render modes and never embeds SVG as an inline image', () => {
  assert.equal(workspaceFileInfo('photo.PNG').kind, 'image')
  assert.equal(workspaceFileInfo('paper.pdf').kind, 'pdf')
  assert.equal(workspaceFileInfo('README.md').kind, 'markdown')
  assert.equal(workspaceFileInfo('report.html').kind, 'html')
  assert.equal(workspaceFileInfo('data.tsv').kind, 'table')
  assert.equal(workspaceFileInfo('src.ts').kind, 'code')
  assert.equal(workspaceFileInfo('Dockerfile').kind, 'code')
  assert.equal(workspaceFileInfo('animation.svg').kind, 'binary')
  assert.equal(workspaceFileInfo('archive.zip').kind, 'binary')
})
