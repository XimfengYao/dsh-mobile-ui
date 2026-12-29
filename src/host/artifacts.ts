import { basename, extname, isAbsolute, resolve } from 'node:path'
import type { ArtifactManifestDto, ArtifactRefDto } from '../contracts/protocol.ts'
import type { DshAdapter } from './dsh.ts'
import { DshError } from './dsh.ts'
import { asNumber, asString, isRecord } from './util.ts'

type ArtifactLocator = {
  v: 1
  s: string
  source: ArtifactRefDto['source']
  seq: number
  index: number
  /** Absolute Host path, resolved against the recorded turn cwd. */
  p: string
  display?: string
}

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg'])
const OFFICE = new Set(['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx'])
const TEXT = new Set([
  'txt', 'log', 'md', 'markdown', 'json', 'jsonl', 'yaml', 'yml', 'toml', 'xml', 'ini', 'conf', 'cfg', 'env',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'css', 'scss', 'less', 'html', 'htm', 'vue', 'svelte', 'astro',
  'py', 'pyw', 'go', 'rs', 'java', 'kt', 'kts', 'scala', 'rb', 'php', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'cs', 'fs',
  'swift', 'm', 'mm', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'sql', 'graphql', 'gql', 'proto', 'gradle',
  'cmake', 'dockerfile', 'makefile', 'diff', 'patch', 'csv', 'tsv', 'tex', 'rst', 'adoc', 'properties', 'lock',
])
const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  pdf: 'application/pdf', html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', md: 'text/markdown; charset=utf-8', markdown: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8', tsv: 'text/tab-separated-values; charset=utf-8', json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export function kindOf(name: string): { ext: string; category: string; mime: string; mode: string } {
  const ext = extname(name).slice(1).toLowerCase()
  let category = 'binary'
  if (IMAGE.has(ext)) category = 'image'
  else if (ext === 'pdf') category = 'pdf'
  else if (OFFICE.has(ext)) category = 'office'
  else if (ext === 'html' || ext === 'htm') category = 'html'
  else if (ext === 'md' || ext === 'markdown') category = 'markdown'
  else if (ext === 'csv' || ext === 'tsv') category = 'table'
  else if (ext === 'diff' || ext === 'patch') category = 'diff'
  else if (TEXT.has(ext) || ext === '') category = 'text'
  const mode = category === 'image' ? 'image' : category === 'pdf' ? 'pdf' : category === 'office' ? 'office-pdf' : category === 'binary' ? 'binary' : category === 'table' ? 'csv' : category === 'markdown' ? 'markdown' : category === 'html' ? 'html' : category === 'diff' ? 'diff' : 'text'
  return { ext, category, mime: MIME[ext] ?? (category === 'text' || category === 'markdown' || category === 'table' || category === 'diff' || category === 'html' ? 'text/plain; charset=utf-8' : 'application/octet-stream'), mode }
}

export class ArtifactService {
  private readonly allowed = new Map<string, { at: number; loc: ArtifactLocator }>()
  constructor(private readonly dsh: DshAdapter) {}

  encode(loc: ArtifactLocator): string {
    return Buffer.from(JSON.stringify(loc), 'utf8').toString('base64url')
  }

  decode(id: string): ArtifactLocator {
    try {
      const loc = JSON.parse(Buffer.from(id, 'base64url').toString('utf8')) as unknown
      if (!isRecord(loc) || loc.v !== 1 || typeof loc.s !== 'string' || typeof loc.p !== 'string' || typeof loc.source !== 'string' || typeof loc.seq !== 'number' || typeof loc.index !== 'number') throw new Error('shape')
      if (!['presented', 'changes', 'inline'].includes(loc.source)) throw new Error('source')
      return loc as unknown as ArtifactLocator
    } catch {
      throw new DshError('bad-request', 400, '无效的产物标识')
    }
  }

  async list(sessionId: string): Promise<ArtifactRefDto[]> {
    const snap = await this.dsh.readSnapshot(sessionId)
    const cwd = asString(snap.header.cwd, process.cwd())
    const changes = this.dsh.workspaceChangesService()
    const out: ArtifactRefDto[] = []
    let lastTitle = ''
    for (const wrapper of snap.records) {
      if (!isRecord(wrapper) || wrapper.type !== 'event' || !isRecord(wrapper.event)) continue
      const event = wrapper.event
      const seq = asNumber(event.seq)
      const data = isRecord(event.data) ? event.data : {}
      if (event.type === 'deliverables/presented') {
        const files = Array.isArray(data.files) ? data.files.filter(isRecord) : []
        for (let index = 0; index < files.length; index += 1) {
          const f = files[index]!
          const rawPath = asString(f.path)
          if (!rawPath) continue
          const absolute = isAbsolute(rawPath) ? resolve(rawPath) : resolve(cwd, rawPath)
          const info = kindOf(absolute)
          const loc: ArtifactLocator = { v: 1, s: sessionId, source: 'presented', seq, index, p: absolute, display: rawPath }
          out.push({
            id: this.encode(loc), source: 'presented', sessionId, seq, index, turn: asNumber(data.turn), path: absolute,
            name: basename(absolute), description: asString(f.description) || undefined, mime: info.mime, category: info.category,
          })
        }
      } else if (event.type === 'workspace/changes') {
        const summary = changes ? changes.summary(sessionId, seq) as any : undefined
        if (!summary || !Array.isArray(summary.files)) continue
        const turnCwd = asString(summary.cwd, cwd)
        for (let index = 0; index < summary.files.length; index += 1) {
          const f = summary.files[index] as Record<string, unknown>
          const rawPath = asString(f.path)
          if (!rawPath) continue
          const absolute = isAbsolute(rawPath) ? resolve(rawPath) : resolve(turnCwd, rawPath)
          const info = kindOf(absolute)
          const loc: ArtifactLocator = { v: 1, s: sessionId, source: 'changes', seq, index, p: absolute, display: asString(f.display, rawPath) }
          out.push({
            id: this.encode(loc), source: 'changes', sessionId, seq, index, turn: asNumber(data.turn, asNumber(summary.turn)), path: absolute,
            name: asString(f.display, basename(absolute)), mime: info.mime, category: info.category, added: asNumber(f.added), removed: asNumber(f.deleted),
            binary: f.binary === true || undefined, unavailable: f.oversized === true || undefined, ...(f.oversized === true ? { reason: '文件过大，未记录改动对比' } : {}),
          })
        }
      }
    }
    // Keep declarations newest-last from log order, but de-duplicate the same
    // delivered path within a turn, preferring its latest description.
    const seen = new Map<string, number>()
    out.forEach((a, i) => { if (a.source === 'presented') seen.set(`${a.turn}:${a.path}`, i) })
    const visible = out.filter((a, i) => a.source !== 'presented' || seen.get(`${a.turn}:${a.path}`) === i)
    const now = Date.now()
    for (const a of visible) {
      const loc = this.decode(a.id)
      this.allowed.set(a.id, { at: now, loc })
    }
    return visible
  }

  /**
   * Artifact ids are opaque references to recorded deliverables/change entries,
   * never a bearer capability for an arbitrary Host path. Authorization always
   * resolves against the session's actual durable projection.
   */
  async authorize(id: string): Promise<ArtifactLocator> {
    const decoded = this.decode(id)
    const cached = this.allowed.get(id)
    if (cached && Date.now() - cached.at < 30_000) return cached.loc
    await this.list(decoded.s)
    const allowed = this.allowed.get(id)
    if (!allowed) throw new DshError('not-found', 404, '该产物声明不存在或已失效')
    return allowed.loc
  }

  async manifest(id: string): Promise<ArtifactManifestDto> {
    const loc = this.decode(id)
    const artifacts = await this.list(loc.s)
    const artifact = artifacts.find((a) => a.id === id)
    if (!artifact) throw new DshError('not-found', 404, '该产物声明不存在或已失效')
    const info = kindOf(loc.p)
    const modes: ArtifactManifestDto['modes'] = []
    let preferredMode: string | undefined
    if (loc.source === 'changes') {
      modes.push({ id: 'diff', label: '改动对比', available: artifact.binary !== true && artifact.unavailable !== true, ...(artifact.unavailable ? { reason: '文件过大，未记录对比' } : artifact.binary ? { reason: '二进制文件没有文本对比' } : {}) })
      preferredMode = modes[0]?.available ? 'diff' : undefined
    }
    if (info.category === 'image' || info.category === 'pdf' || info.category === 'text' || info.category === 'markdown' || info.category === 'html' || info.category === 'table' || info.category === 'diff') {
      modes.push({ id: info.mode, label: info.category === 'image' ? '图片' : info.category === 'pdf' ? 'PDF' : info.category === 'table' ? '表格' : info.category === 'html' ? '网页' : info.category === 'diff' ? '差异' : '文档', available: true })
      preferredMode ??= info.mode
    } else if (info.category === 'office') {
      const available = this.dsh.has('officeKit') && this.dsh.has('workspaceFiles')
      modes.push({ id: 'office-pdf', label: '只读预览', available, ...(available ? {} : { reason: '当前 Host 未提供 Office 转换引擎' }) })
      if (available) preferredMode ??= 'office-pdf'
    } else {
      modes.push({ id: 'binary', label: '原文件', available: true })
      preferredMode = 'binary'
    }
    modes.push({ id: 'download', label: '下载原文件', available: true })
    return { artifact, modes, preferredMode, capabilities: { officeKit: this.dsh.has('officeKit') } }
  }
}
