/** Fail fast if the public release identity, provenance, notices or clean dist drift. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const checks = []
const ok = (condition, message) => { if (condition) checks.push(message); else failures.push(message) }
const text = (rel) => readFileSync(join(root, rel), 'utf8')
const pkg = JSON.parse(text('package.json'))
const NAME = '@maplebytes/dsh-mobile-ui'
const EMAIL = '987846224@qq.com'
const REPO = 'https://github.com/XimfengYao/dsh-mobile-ui'
const RELEASE = '0.7.5'

// Release identity.
ok(pkg.name === NAME, 'package name is the unique scoped brand')
ok(pkg.version === RELEASE, `current release is v${RELEASE}`)
ok(pkg.private !== true, 'package is publishable (private is not true)')
ok(pkg.license === 'MIT', 'package license is MIT')
ok(pkg.author === `${NAME} <${EMAIL}>`, 'author name and contact email are consistent')
ok(pkg.repository?.url === `git+${REPO}.git`, 'repository points to the real GitHub repository')
ok(pkg.homepage === `${REPO}#readme`, 'homepage points to the repository README')
ok(pkg.bugs?.url === `${REPO}/issues` && pkg.bugs?.email === EMAIL, 'issue tracker and security/contact email are consistent')
ok(Array.isArray(pkg.keywords) && pkg.keywords.includes('dsh-plugin'), 'keywords include dsh-plugin')
ok(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'DSH bundle patch is declared')
ok(pkg.engines?.node === '>=22.13.0' && pkg.engines?.dsh === '>=0.2.0-rc.1', 'Node and DSH ranges are explicit (DSH supported from 0.2.0-rc.1)')

const requiredFiles = ['dist', 'locale', 'docs/DETAIL.*.md', 'docs/COMPATIBILITY.md', 'docs/PROVENANCE.md', 'docs/screenshots', 'icon.svg', 'cordis.patch.yml', 'README.md', 'README.zh.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'PRIVACY.md', 'SECURITY.md', 'CHANGELOG.md', 'screenshots.json']
for (const f of requiredFiles) ok(pkg.files?.includes(f), `publish files include ${f}`)
ok(!pkg.files?.includes('docs'), 'private/internal docs directory is not published wholesale')
ok(!existsSync(join(root, 'docs/ROADMAP.md')), 'private internal roadmap is not in public docs')
ok(text('LICENSE').includes(`Copyright (c) 2026 ${NAME} <${EMAIL}>`), 'MIT copyright holder is filled')
const patch = text('cordis.patch.yml')
ok(patch.includes("name: '@maplebytes/dsh-mobile-ui'"), 'Cordis row uses the scoped npm name')
ok(!/name:\s*dsh-mobile-web/.test(patch), 'Cordis row no longer uses the legacy package name')

// Public facing documents carry one identity and honest policies.
for (const rel of ['README.md', 'README.zh.md', 'docs/DETAIL.en.md', 'docs/DETAIL.zh.md']) {
  const t = text(rel)
  ok(t.includes(NAME), `${rel} shows the exact brand/package`)
  ok(t.includes(EMAIL), `${rel} carries the contact email`)
  ok(t.includes('MIT') && /not affiliated|无隶属|非 DeepSeek/i.test(t), `${rel} states MIT and non-affiliation`)
  ok(!/DSH Mobile Web|DSH 移动 Web|DSH Mobile/.test(t), `${rel} has no legacy product title`)
}
for (const rel of ['PRIVACY.md', 'SECURITY.md']) {
  ok(text(rel).includes(EMAIL), `${rel} carries the contact email`)
  ok(text(rel).includes(RELEASE), `${rel} states the supported/current version`)
}
ok(text('PRIVACY.md').includes('User-Agent') && text('PRIVACY.md').includes('not end-to-end'), 'privacy notice discloses device metadata and Cloudflare TLS boundary')
ok(/prompt editor/i.test(text('PRIVACY.md')) && /model charges apply|may incur/i.test(text('PRIVACY.md')), 'privacy notice discloses auxiliary model prompt processing/cost')
ok(/voice input/i.test(text('PRIVACY.md')) && /host-local/i.test(text('PRIVACY.md')) && /audio duration/i.test(text('PRIVACY.md')), 'privacy notice discloses voice recording, selected providers and possible audio billing')
ok(text('CHANGELOG.md').includes('## [0.7.3]') && text('CHANGELOG.md').includes(`## [${RELEASE}]`), `changelog records v${RELEASE} and the first public release`)
ok(text('docs/PROVENANCE.md').includes('clean rewrite'), 'provenance record documents original optimizer rewrite')
ok(text('docs/COMPATIBILITY.md').includes('0.2.0-rc.1') && text('docs/COMPATIBILITY.md').includes('0.3.0-rc.2'), 'compatibility matrix documents both verified host generations')

// No source marker from the removed upstream template or unsafe internal personal paths.
const sourceFiles = []
for (const dir of ['src']) {
  const walk = (rel) => {
    for (const name of readdirSync(join(root, rel))) {
      const child = `${rel}/${name}`
      if (statSync(join(root, child)).isDirectory()) walk(child)
      else if (/\.(ts|tsx|js|mjs|css|html|json|webmanifest)$/.test(name)) sourceFiles.push(child)
    }
  }
  walk(dir)
}
const bannedSource = ['linshenkx', 'user-prompt-basic', 'dsh-prompt-optimizer', 'GNU AFFERO GENERAL PUBLIC LICENSE']
for (const rel of sourceFiles) {
  const t = text(rel)
  for (const marker of bannedSource) ok(!t.includes(marker), `${rel} does not contain removed provenance marker ${marker}`)
  ok(!t.includes('C:\\Users\\yaoxf') && !t.includes('C:/Users/yaoxf'), `${rel} has no developer-local absolute path`)
}
const optimizer = text('src/host/prompt-optimizer.ts')
ok(optimizer.includes("You are the careful prompt editor bundled with @maplebytes/dsh-mobile-ui."), 'optimizer uses the original MapleBytes editing brief')
ok(optimizer.includes('Draft as JSON:'), 'optimizer quotes the draft as JSON evidence')
ok(optimizer.includes('Output only the rewritten draft text.'), 'optimizer requests only the edited draft')

// Runtime package licenses: permissive only and fully reproduced.
const allowed = /^(MIT|ISC|Apache-2\.0|BSD-3-Clause|\(?MPL-2\.0 OR Apache-2\.0\)?)$/
const lock = JSON.parse(text('package-lock.json'))
ok(lock.name === NAME && lock.version === pkg.version && lock.packages?.['']?.name === NAME, 'package-lock root identity matches package.json')
const notices = text('THIRD_PARTY_NOTICES.md')
let runtimeCount = 0
for (const [path, meta] of Object.entries(lock.packages ?? {})) {
  if (!path || meta.link) continue
  ok(allowed.test(meta.license ?? ''), `locked package ${path} uses a permissive/compatible license`)
  if (meta.dev || meta.optional) continue
  const dir = join(root, path)
  if (!existsSync(dir)) continue
  runtimeCount++
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
  ok(notices.includes(`### ${name} ${meta.version}`), `THIRD_PARTY_NOTICES.md includes ${name}@${meta.version}`)
}
ok(runtimeCount >= 30, `license inventory covers the runtime closure (${runtimeCount} installed packages)`)
ok(notices.includes('Copyright (c) 2026 WNLUO') && notices.includes('Copyright (c) 2026 lklkuu') && notices.includes('Copyright (c) 2026 DeepSeek'), 'credited MIT upstream notices retain their copyright lines')
ok(!/GNU AFFERO|\bAGPL\b/.test(notices), 'third-party notices contain no AGPL license text')

// Built artifact identity and cleanliness.
const assets = join(root, 'dist/mobile/assets')
if (!existsSync(assets)) failures.push('dist is missing; run npm run build before release check')
else {
  const mainJs = readdirSync(assets).filter((f) => /^main\.[0-9a-f]{10}\.js$/.test(f))
  const mainCss = readdirSync(assets).filter((f) => /^main\.[0-9a-f]{10}\.css$/.test(f))
  ok(mainJs.length === 1 && mainCss.length === 1, 'mobile dist has exactly one current main JS and CSS bundle')
  ok(!existsSync(join(assets, 'main.js')) && !existsSync(join(assets, 'main.css')), 'unhashed intermediate bundles were finalized away')
  for (const licensed of ['pdf.worker.mjs', 'cmaps/LICENSE', 'standard_fonts/LICENSE_FOXIT', 'standard_fonts/LICENSE_LIBERATION']) ok(existsSync(join(assets, licensed)), `dist keeps PDF.js licensed asset ${licensed}`)
  const host = text('dist/host/index.js')
  ok(!host.includes('linshenkx') && !host.includes('GNU AFFERO'), 'host bundle contains no removed upstream template markers')
  ok(host.includes('You are the careful prompt editor bundled with @maplebytes/dsh-mobile-ui.'), 'host bundle contains the original prompt editor')
  const client = text('dist/client/index.js')
  ok(client.includes('id: "@maplebytes/dsh-mobile-ui"'), 'desktop client module ID is the scoped package name')
  const mobileHtml = text('dist/mobile/index.html')
  ok(mobileHtml.includes('@maplebytes/dsh-mobile-ui'), 'PWA shell title is the exact brand')
  const manifest = JSON.parse(text('dist/mobile/manifest.webmanifest'))
  ok(manifest.name.includes(NAME) && manifest.start_url === '/', 'PWA manifest carries the branded name')
  const sw = text('dist/mobile/sw.js')
  ok(sw.includes(`/assets/${mainJs[0]}`) && sw.includes(`/assets/${mainCss[0]}`), 'service worker points to current hashed assets')
  ok(!sw.includes('__'), 'service worker placeholders are finalized')
}

// Screenshots are sanitized repository-relative assets, not private .artifacts captures.
if (!existsSync(join(root, 'screenshots.json'))) failures.push('screenshots.json is missing')
else {
  const shots = JSON.parse(text('screenshots.json'))
  ok(Array.isArray(shots) && shots.length >= 1 && shots.length <= 8, 'screenshots.json lists 1-8 images')
  for (const shot of shots) {
    ok(typeof shot === 'string' && /^docs\/screenshots\/[a-z0-9-]+\.(png|jpg|jpeg|webp)$/.test(shot), `screenshot path is clean relative asset (${shot})`)
    ok(existsSync(join(root, shot)) && statSync(join(root, shot)).size > 5000, `screenshot exists and is non-trivial (${shot})`)
  }
}

if (failures.length) {
  console.error(`release check failed (${failures.length}):`)
  for (const f of failures) console.error(' -', f)
  process.exit(1)
}
for (const c of checks) console.log(`  ok ${c}`)
console.log(`release check passed: ${checks.length} assertions, ${runtimeCount} runtime packages`)
