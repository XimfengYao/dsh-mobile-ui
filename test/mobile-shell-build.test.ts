import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const out = join(process.cwd(), 'dist', 'mobile')
const built = existsSync(join(out, 'index.html'))

test('built mobile shell uses content-hashed JS/CSS and matching precache URLs', { skip: !built }, () => {
  const html = readFileSync(join(out, 'index.html'), 'utf8')
  const sw = readFileSync(join(out, 'sw.js'), 'utf8')
  const js = html.match(/src="(\/assets\/main\.[0-9a-f]{10}\.js)"/)?.[1]
  const css = html.match(/href="(\/assets\/main\.[0-9a-f]{10}\.css)"/)?.[1]
  assert.ok(js, 'index.html must reference a content-hashed module script')
  assert.ok(css, 'index.html must reference a content-hashed stylesheet')
  assert.ok(existsSync(join(out, js)), 'hashed JS exists')
  assert.ok(existsSync(join(out, css)), 'hashed CSS exists')
  assert.equal(readdirSync(join(out, 'assets')).includes('main.js'), false, 'unhashed main.js must not remain')
  assert.equal(readdirSync(join(out, 'assets')).includes('main.css'), false, 'unhashed main.css must not remain')
  assert.ok(sw.includes(`'${js}'`) && sw.includes(`'${css}'`), 'service worker precaches the exact hashed URLs')
  assert.equal(sw.includes('__'), false, 'all service-worker placeholders are replaced')
  assert.match(sw, /const CACHE = 'dshmw-shell-\d+\.\d+\.\d+-[0-9a-f]{10}'/)
  assert.ok(sw.includes('networkFirst(req'), 'shell requests are network-first while online')
  assert.ok(sw.includes("fetch(req, { cache: 'no-store' })"))
  assert.ok(sw.includes("cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))"))
  assert.ok(sw.includes("type: 'window'") && sw.includes('client.navigate(client.url)'), 'old open clients are refreshed when a new worker replaces an old cache')
})
