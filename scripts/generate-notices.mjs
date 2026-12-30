/** Regenerate THIRD_PARTY_NOTICES.md from installed runtime packages and credited upstream work. */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
const lines = [
  '# Third-Party Notices',
  '',
  `@maplebytes/dsh-mobile-ui ${pkg.version} is licensed under the MIT License in the root LICENSE file.`,
  'The distribution also contains or adapts the following third-party works. Their licenses apply to those works; this notice does not change the license of the project as a whole.',
  '',
  '## Credited upstream projects',
  '',
]

const mitText = (holder) => `MIT License

Copyright (c) 2026 ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`

lines.push(
  '### WNLUO/dsh-mobile-plugin',
  '',
  'Source: https://github.com/WNLUO/dsh-mobile-plugin',
  '',
  'Use in this project: the drive-root discovery approach for `src/host/directory-browse.ts` and the desktop sidebar launcher placement approach were informed by this project. The implementations here are direct Node.js/DSH code; GUI and relay/runtime code from that project are not bundled.',
  '',
  '```text',
  mitText('WNLUO'),
  '```',
  '',
  '### lklkuu/dsh-prompt-optimizer',
  '',
  'Source: https://github.com/lklkuu/dsh-prompt-optimizer (v0.1.3)',
  '',
  'Use in this project: an earlier private revision adapted its auxiliary prompt-optimization flow. In v0.7.3 the optimizer implementation and editing instructions in `src/host/prompt-optimizer.ts` are an original clean rewrite by this project; no upstream prompt template is distributed.',
  '',
  '```text',
  mitText('lklkuu'),
  '```',
  '',
  '### DeepSeek Harness voice-input client',
  '',
  'Source: https://github.com/deepseek-ai/deepseek-harness — `@deepseek-ai/dsh-experimental-client-ui-voice-input`',
  '',
  'Use in this project: `src/mobile/voice.ts` adapts the browser microphone capture, mono downmix/resampling and PCM16 WAV encoding approach from that optional DSH package so the standalone PWA can submit recordings to DSH speech services. The surrounding mobile UI, conditional capability probe, upload route, automatic prompt editing and fallbacks are maintained in this repository. DSH is not bundled as a runtime dependency.',
  '',
  '```text',
  mitText('DeepSeek'),
  '```',
  '',
  '## Bundled npm packages',
  '',
)

const included = []
const missing = []
for (const [path, meta] of Object.entries(lock.packages ?? {})) {
  if (!path || meta.link || meta.dev || meta.optional) continue
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
  const dir = join(root, path)
  if (!existsSync(dir)) continue // optional native packages not installed or bundled
  const candidates = readdirSync(dir).filter((f) => /^(license|licence|copying|notice)([-.].*)?$/i.test(f)).sort((a, b) => {
    if (/^licen[cs]e$/i.test(a)) return -1
    if (/^licen[cs]e$/i.test(b)) return 1
    return a.localeCompare(b)
  })
  if (!candidates.length) { missing.push(`${name}@${meta.version}`); continue }
  included.push({ name, meta, dir, candidates })
}
if (missing.length) {
  console.error('Runtime packages missing license files:', missing.join(', '))
  process.exit(1)
}
for (const { name, meta, dir, candidates } of included) {
  lines.push(`### ${name} ${meta.version}`, '', `Declared license: ${meta.license ?? 'see texts below'}`, '')
  for (const file of candidates) {
    const text = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim()
    lines.push(`Source file: \`${file}\``, '', '```text', text, '```', '')
  }
}
lines.push(
  '## PDF.js bundled assets',
  '',
  'The mobile distribution also contains PDF.js CMap data and standard fonts copied from `pdfjs-dist` by `scripts/finalize-mobile.mjs`:',
  '',
  '- `dist/mobile/assets/cmaps/LICENSE` (Adobe CMap copyright and redistribution terms)',
  '- `dist/mobile/assets/standard_fonts/LICENSE_FOXIT` (PDFium / Foxit font terms)',
  '- `dist/mobile/assets/standard_fonts/LICENSE_LIBERATION` (Liberation font license)',
  '',
  'Those files are kept alongside the assets in every build. The PDF.js package license is reproduced above. No `@napi-rs/canvas` native optional package is installed or bundled by this repository.',
  '',
)
const target = join(root, 'THIRD_PARTY_NOTICES.md')
writeFileSync(target, lines.join('\n'), 'utf8')
console.log(`wrote THIRD_PARTY_NOTICES.md (${included.length} npm packages)`)
