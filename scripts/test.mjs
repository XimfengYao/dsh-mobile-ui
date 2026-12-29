import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = join(root, '.test-build')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const tests = readdirSync(join(root, 'test')).filter((x) => x.endsWith('.test.ts'))
if (!tests.length) { console.log('no tests'); process.exit(0) }
const esbuild = join(root, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe')
const result = spawnSync(esbuild, [
  ...tests.map((x) => join(root, 'test', x)),
  '--bundle', '--platform=node', '--format=esm', '--target=node22',
  `--outdir=${out}`, '--outbase=' + join(root, 'test'),
  '--packages=external', '--log-level=warning',
], { cwd: root, stdio: 'inherit' })
if (result.status !== 0) process.exit(result.status ?? 1)
const testRun = spawnSync(process.execPath, ['--test', ...tests.map((x) => join(out, x.replace(/\.ts$/, '.js')))], { cwd: root, stdio: 'inherit' })
process.exit(testRun.status ?? 1)
