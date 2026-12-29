import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve as resolvePath } from 'node:path'
import { marked } from 'marked'
import { classifyMarkdownHref, markLocalMarkdownAnchors, normalizeMarkdownLinkSources } from '../src/mobile/markdown-links.ts'
import { DshAdapter, DshError } from '../src/host/dsh.ts'

const windowsDraft = '[界面截图预览：设置页](<C:\\Users\\Demo\\project\\.artifacts\\ui-settings.png>)'

test('Windows paths before a dot survive marked and become actionable local anchors', () => {
  const prepared = normalizeMarkdownLinkSources(windowsDraft)
  assert.ok(prepared.includes('project/.artifacts/ui-settings.png'))
  const raw = marked.parse(prepared, { async: false }) as string
  assert.ok(raw.includes('href="C:/Users/Demo/project/.artifacts/ui-settings.png"'))
  const local = markLocalMarkdownAnchors(raw, true)
  assert.ok(local.includes('data-local-link=""'))
  assert.ok(local.includes('data-local-href="C:/Users/Demo/project/.artifacts/ui-settings.png"'))
  assert.ok(local.includes('role="button" tabindex="0"'))
  assert.ok(!/(?:\s|<)href="C:/.test(local))
  assert.ok(local.includes('界面截图预览：设置页'))
  assert.ok(markLocalMarkdownAnchors(raw, false).includes('<a class="md-local-ref">'))
})

test('link normalization does not rewrite fenced code samples and preserves external links', () => {
  const source = `[官网](https://example.com/a?x=1&y=2) and [mail](mailto:dev@example.com)\n\n\`\`\`md\n[fake](<C:\\Users\\me\\.artifacts\\x.png>)\n\`\`\`\n\n[again](<C:\\work\\.artifacts\\a b.png>)`
  const prepared = normalizeMarkdownLinkSources(source)
  assert.ok(prepared.includes('```md\n[fake](<C:\\Users\\me\\.artifacts\\x.png>)'))
  assert.ok(prepared.includes('[again](<C:/work/.artifacts/a b.png>)'))
  const raw = marked.parse(prepared, { async: false }) as string
  const markedUp = markLocalMarkdownAnchors(raw, true)
  assert.ok(markedUp.includes('<a href="https://example.com/a?x=1&y=2"'))
  assert.ok(markedUp.includes('<a href="mailto:dev@example.com"'))
  assert.ok(markedUp.includes('data-local-href="C:/work/.artifacts/a%20b.png"'))
})

test('href classifier distinguishes external web links, local paths, anchors and dangerous schemes', () => {
  for (const href of ['https://example.com/a?b=1&amp;c=2', 'http://localhost:3000/x', 'mailto:a@b.com', 'tel:+8613800000000', '//cdn.example.com/a.png']) assert.equal(classifyMarkdownHref(href), 'external', href)
  for (const href of ['C:/work/.artifacts/a%20b.png', 'file:///C:/work/a.png', 'file:///home/me/a.png', './docs/%E6%8A%A5%E5%91%8A.md', '../README.md', '/home/me/a.png', 'src/app.ts', 'C:\\work\\a.txt', '\\\\server\\share\\a.txt']) assert.equal(classifyMarkdownHref(href), 'local', href)
  assert.equal(classifyMarkdownHref('#section'), 'anchor')
  for (const href of ['javascript:alert(1)', 'data:text/html,evil', 'vbscript:msgbox(1)', 'blob:https://example.com/x', 'custom-scheme:foo', '']) assert.equal(classifyMarkdownHref(href), 'unsafe', href)
})

const root = resolvePath(process.cwd(), 'fake-workspace')
const rootPosix = root.replace(/\\/g, '/')
function adapter(statOverride?: (candidate: string) => any) {
  const statCalls: string[] = []
  const wf = {
    scopeOf: async () => ({ workspaceRoot: root }),
    stat: async (_scope: any, candidate: string) => {
      statCalls.push(candidate)
      if (statOverride) return statOverride(candidate)
      return { absolutePath: candidate, version: 'v1', bytes: 321 }
    },
  }
  return { calls: statCalls, dsh: new DshAdapter({ get: (name: string) => name === 'workspaceFiles' ? wf : undefined }) }
}

test('resolveWorkspaceLink maps local conversation links to workspace-relative preview paths', async () => {
  const { dsh, calls } = adapter()
  const absolute = `${rootPosix}/.artifacts/ui actual-v063.png`.replace(/ /g, '%20')
  assert.deepEqual(await dsh.resolveWorkspaceLink('s', absolute), { path: '.artifacts/ui actual-v063.png', name: 'ui actual-v063.png', bytes: 321 })
  assert.deepEqual(await dsh.resolveWorkspaceLink('s', `file:///${rootPosix.replace(/^\/+/, '')}/docs/notes.md`), { path: 'docs/notes.md', name: 'notes.md', bytes: 321 })
  assert.deepEqual(await dsh.resolveWorkspaceLink('s', './src/%E6%B5%8B%E8%AF%95.ts'), { path: 'src/测试.ts', name: '测试.ts', bytes: 321 })
  assert.deepEqual(await dsh.resolveWorkspaceLink('s', 'src\\sub\\app.ts'), { path: 'src/sub/app.ts', name: 'app.ts', bytes: 321 })
  assert.equal(calls.length, 4)
})

test('resolveWorkspaceLink rejects escapes, outside absolute paths, symlink escapes and missing files', async () => {
  const { dsh, calls } = adapter()
  await assert.rejects(() => dsh.resolveWorkspaceLink('s', 'src/../../secret.txt'), (e: any) => e instanceof DshError && e.status === 403)
  assert.equal(calls.length, 0, 'lexical escapes never call stat')
  await assert.rejects(() => dsh.resolveWorkspaceLink('s', resolvePath(root, '..', 'outside.txt').replace(/\\/g, '/')), (e: any) => e instanceof DshError && e.status === 403)
  assert.equal(calls.length, 0)
  await assert.rejects(() => dsh.resolveWorkspaceLink('s', ''), (e: any) => e instanceof DshError && e.status === 400)
  await assert.rejects(() => dsh.resolveWorkspaceLink('s', 'a'.repeat(9000)), (e: any) => e instanceof DshError && e.status === 400)
  const symlink = adapter(() => ({ absolutePath: resolvePath(root, '..', 'leaked.txt'), version: 'v1' }))
  await assert.rejects(() => symlink.dsh.resolveWorkspaceLink('s', 'docs/link.md'), (e: any) => e instanceof DshError && e.status === 403)
  const missing = adapter(() => { throw new Error('ENOENT') })
  await assert.rejects(() => missing.dsh.resolveWorkspaceLink('s', 'docs/missing.png'), (e: any) => e instanceof DshError && e.status === 404)
})
