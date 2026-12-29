/** Start every build from an empty dist so old hashed bundles never enter a release. */
import { existsSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const target = join(root, 'dist')
if (existsSync(target)) rmSync(target, { recursive: true, force: true })
console.log('cleaned dist/')
