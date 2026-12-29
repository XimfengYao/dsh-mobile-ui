/**
 * Host-side directory browsing for the remote mobile client. The native
 * directory picker runs on the desktop's display, so a phone needs these
 * read-only filesystem primitives to choose any folder on the computer.
 *
 * The drive-root idea is adapted from MIT-licensed
 * WNLUO/dsh-mobile-plugin/lib/mobile/drive-roots.js, implemented directly over
 * Node's fs instead of that plugin's relay/runtime.
 */
import { homedir as osHomedir } from 'node:os'
import { basename, dirname, join, posix, resolve, win32 } from 'node:path'
import { readdir, stat } from 'node:fs/promises'

export class DirectoryBrowseError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
    this.name = 'DirectoryBrowseError'
  }
}

export interface DirectoryRow { name: string; path: string; hidden: boolean }
export interface DirectoryListing {
  path: string
  home: string
  roots: DirectoryRow[]
  crumbs: DirectoryRow[]
  entries: DirectoryRow[]
  truncated: boolean
}

interface BrowseOptions {
  platform?: NodeJS.Platform
  home?: string
  statFile?: (path: string) => Promise<{ isDirectory(): boolean }>
  readdirFile?: typeof readdir
  maxEntries?: number
}

/** A fixed filesystem location: Windows requires drive/UNC, POSIX requires '/'. */
export function isFullyQualifiedPath(value: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!value || value.includes('\0')) return false
  return platform === 'win32'
    ? win32.isAbsolute(value) && /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/]+[^\\/]+)/.test(value)
    : posix.isAbsolute(value)
}

export function ancestryCrumbs(target: string): DirectoryRow[] {
  const crumbs: DirectoryRow[] = []
  let current = target
  for (;;) {
    const parent = dirname(current)
    crumbs.unshift({ name: parent === current ? current : basename(current) || current, path: current, hidden: false })
    if (parent === current) return crumbs
    current = parent
  }
}

async function listRoots(platform: NodeJS.Platform, statFile: (p: string) => Promise<{ isDirectory(): boolean }>, readdirFile: typeof readdir): Promise<DirectoryRow[]> {
  if (platform === 'win32') {
    const rows = await Promise.all('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(async (letter) => {
      const root = { name: `${letter}:`, path: `${letter}:\\`, hidden: false }
      try { return (await statFile(root.path)).isDirectory() ? root : null } catch { return null }
    }))
    return rows.filter((row): row is DirectoryRow => row !== null)
  }
  const roots: DirectoryRow[] = [{ name: '/', path: '/', hidden: false }]
  if (platform === 'darwin') {
    try {
      const volumes = await readdirFile('/Volumes', { withFileTypes: true }) as any[]
      for (const entry of volumes) {
        if (entry.name.startsWith('.') || entry.isSymbolicLink?.()) continue
        const volumePath = `/Volumes/${entry.name}`
        try { if ((await statFile(volumePath)).isDirectory()) roots.push({ name: entry.name, path: volumePath, hidden: false }) } catch { /* vanished mount */ }
      }
    } catch { /* /Volumes may not be readable */ }
  }
  return roots
}

function fsFailure(error: unknown, target: string): DirectoryBrowseError {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as any).code) : ''
  if (code === 'ENOENT' || code === 'ENOTDIR') return new DirectoryBrowseError(`电脑上不存在这个目录：${target}`, 404)
  if (code === 'EACCES' || code === 'EPERM') return new DirectoryBrowseError(`电脑没有授权读取这个目录：${target}`, 403)
  if (code === 'EINVAL' || code === 'EISDIR') return new DirectoryBrowseError(`不是有效的目录：${target}`, 400)
  return new DirectoryBrowseError(`无法读取电脑目录：${target}`, 400)
}

export async function listComputerDirectories(input?: string | null, options: BrowseOptions = {}): Promise<DirectoryListing> {
  const platform = options.platform ?? process.platform
  const statFile = options.statFile ?? stat
  const readdirFile = options.readdirFile ?? readdir
  const maxEntries = Math.max(1, options.maxEntries ?? 1000)
  let home = options.home ?? osHomedir()
  if (!isFullyQualifiedPath(home, platform)) home = platform === 'win32' ? `${process.env.SystemDrive || 'C:'}\\` : '/'
  const requested = input === undefined || input === null ? home : input
  if (typeof requested !== 'string' || !requested || requested.includes('\0')) throw new DirectoryBrowseError('目录路径无效', 400)
  if (!isFullyQualifiedPath(requested, platform)) throw new DirectoryBrowseError('请输入完整的绝对目录路径（例如 C:\\项目 或 /home/me/project）', 400)
  const target = resolve(requested)
  const roots = await listRoots(platform, statFile, readdirFile)
  let raw: any[]
  try { raw = await readdirFile(target, { withFileTypes: true }) as any[] }
  catch (error) { throw fsFailure(error, target) }
  const entries: DirectoryRow[] = []
  let truncated = false
  for (const entry of raw) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
    const entryPath = join(target, entry.name)
    if (entry.isSymbolicLink()) {
      try { if (!(await statFile(entryPath)).isDirectory()) continue } catch { continue }
    }
    if (entries.length >= maxEntries) { truncated = true; break }
    entries.push({ name: entry.name, path: entryPath, hidden: entry.name.startsWith('.') })
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
  return { path: target, home, roots, crumbs: ancestryCrumbs(target), entries, truncated }
}
