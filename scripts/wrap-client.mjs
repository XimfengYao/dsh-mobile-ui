import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const id = JSON.stringify(pkg.name)
const file = join('dist', 'client', 'bundle.cjs')
const code = readFileSync(file, 'utf8')
const wrapped = `/* Built by ${pkg.name}. React comes from the DSH browser module table. */
window.__ModuleLoader__.load({
  id: ${id},
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
${code}
    return module.exports;
  }
});
`
writeFileSync(join('dist', 'client', 'index.js'), wrapped, 'utf8')
rmSync(file, { force: true })
console.log('built dist/client/index.js for ' + pkg.name)
