/** Pure fs finalization for the mobile PWA after native esbuild produced assets. */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'dist', 'mobile')
mkdirSync(join(out, 'assets'), { recursive: true })
const pdfjs = join(root, 'node_modules/pdfjs-dist')
copyFileSync(join(pdfjs, 'build/pdf.worker.min.mjs'), join(out, 'assets/pdf.worker.mjs'))
for (const dir of ['cmaps', 'standard_fonts']) {
  const source = join(pdfjs, dir)
  if (existsSync(source)) cpSync(source, join(out, 'assets', dir), { recursive: true })
}
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
for (const name of ['manifest.webmanifest', 'sw.js', 'icon.svg']) copyFileSync(join(root, 'src/mobile', name), join(out, name === 'icon.svg' ? 'assets/icon.svg' : name))
const fingerprint = (...parts) => {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(part)
  return hash.digest('hex').slice(0, 10)
}
// Fixed /assets/main.js URLs were unknowingly pinned forever by the old
// cache-first worker. Content-addressed names let even that old worker fetch
// a new shell when the fresh index.html points at it.
const assets = join(out, 'assets')
const mainJs = readFileSync(join(assets, 'main.js'))
const mainCss = readFileSync(join(assets, 'main.css'))
const mainJsName = `main.${fingerprint(mainJs)}.js`
const mainCssName = `main.${fingerprint(mainCss)}.css`
renameSync(join(assets, 'main.js'), join(assets, mainJsName))
renameSync(join(assets, 'main.css'), join(assets, mainCssName))
const cacheId = `${version}-${fingerprint(version, mainJs, mainCss)}`
const sw = readFileSync(join(out, 'sw.js'), 'utf8')
  .replaceAll('__CACHE_ID__', cacheId)
  .replaceAll('__MAIN_JS__', `/assets/${mainJsName}`)
  .replaceAll('__MAIN_CSS__', `/assets/${mainCssName}`)
if (sw.includes('__')) throw new Error('service worker placeholders were not finalized')
writeFileSync(join(out, 'sw.js'), sw, 'utf8')
const html = readFileSync(join(root, 'src/mobile/index.html'), 'utf8')
  .replace('__APP_VERSION__', version)
  .replace('/assets/main.css', `/assets/${mainCssName}`)
  .replace('/assets/main.js', `/assets/${mainJsName}`)
writeFileSync(join(out, 'index.html'), html, 'utf8')
console.log(`finalized dist/mobile/ (${mainJsName}, ${mainCssName}, cache ${cacheId})`)
