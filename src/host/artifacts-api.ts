import type { IncomingMessage, ServerResponse } from 'node:http'
import type { MobileWebServer } from './server.ts'
import type { ArtifactService } from './artifacts.ts'
import { kindOf } from './artifacts.ts'
import { DshError } from './dsh.ts'

/** DSH workspaceFiles.read is 1-based; clamp missing, zero, negative and malformed line offsets. */
export function requestedLineOffset(raw: string | null): number {
  return Math.max(1, Math.floor(Number(raw ?? '1') || 1))
}

function attachmentHeader(name: string, inline: boolean): string {
  const fallback = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_')
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

export async function handleArtifacts(server: MobileWebServer, req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (!url.pathname.startsWith('/api/v1/artifacts/') && !/^\/api\/v1\/sessions\/[^/]+\/artifacts$/.test(url.pathname)) return false
  const artifacts = server.artifactService
  if (!artifacts) return false
  const method = req.method ?? 'GET'
  try {
    let match = /^\/api\/v1\/sessions\/([^/]+)\/artifacts$/.exec(url.pathname)
    if (match && method === 'GET') {
      if (!server.artifactService) { server.json(res, 503, { error: { code: 'unavailable', message: '产物服务尚未启用' } }); return true }
      const sid = decodeURIComponent(match[1]!)
      server.json(res, 200, { items: await artifacts.list(sid) })
      return true
    }
    match = /^\/api\/v1\/artifacts\/([^/]+)(?:\/(text|blob|download|diff|preview\.pdf|office-images))?$/.exec(url.pathname)
    if (!match) return false
    if (method !== 'GET') { server.json(res, 405, { error: { code: 'bad_request', message: 'Method not allowed' } }); return true }
    const id = decodeURIComponent(match[1]!)
    const action = match[2] ?? ''
    const loc = await artifacts.authorize(id)
    const abort = new AbortController()
    res.on('close', () => { if (!res.writableFinished) abort.abort() })
    if (!action) {
      server.json(res, 200, await artifacts.manifest(id))
      return true
    }
    const dsh = server.dsh
    const info = kindOf(loc.p)
    const name = loc.display?.split(/[\\/]/).pop() || loc.p.split(/[\\/]/).pop() || 'file'
    if (action === 'diff') {
      if (loc.source !== 'changes') throw new DshError('bad-request', 400, '只有已记录的改动支持对比')
      const changes = dsh.workspaceChangesService()
      if (!changes) throw new DshError('unavailable', 503, '当前 Host 不提供改动记录服务')
      const diff = await changes.diff(loc.s, loc.seq, loc.index, abort.signal)
      if (diff === undefined) throw new DshError('not-found', 404, '本轮改动对比已不在 Host 中保留')
      server.json(res, 200, { diff })
      return true
    }
    if (action === 'text') {
      if (!['text', 'markdown', 'html', 'table', 'diff', 'office'].includes(info.category)) throw new DshError('unsupported', 415, '此文件不是文本')
      // workspaceFiles.read addresses lines from 1; callers advance with offset + lines returned.
      const offset = requestedLineOffset(url.searchParams.get('offset'))
      const limit = Math.min(2000, Math.max(20, Math.floor(Number(url.searchParams.get('limit') ?? '400') || 400)))
      const value = await dsh.readFileText(loc.s, loc.p, { offset, limit }, abort.signal)
      server.json(res, 200, { content: value, category: info.category, ext: info.ext, name })
      return true
    }
    if (action === 'preview.pdf') {
      if (info.category === 'office') {
        const value = await dsh.renderOfficePdf(loc.s, loc.p, abort.signal)
        if (abort.signal.aborted) return true
        await server.sendBinary(res, 200, 'application/pdf', value.data, { 'Content-Disposition': attachmentHeader(`${name}.pdf`, true) })
        return true
      }
      if (info.category !== 'pdf') throw new DshError('unsupported', 415, '此文件不是 PDF 或 Office 文档')
      const value = await dsh.readFileBytes(loc.s, loc.p, {}, abort.signal)
      await server.sendBinary(res, 200, 'application/pdf', value.data, { 'Content-Disposition': attachmentHeader(name, true) })
      return true
    }
    if (action === 'blob' || action === 'download') {
      const inline = action === 'blob' && (info.category === 'image' || info.category === 'pdf')
      if (action === 'blob' && !inline) throw new DshError('unsupported', 415, '该格式不能直接内联')
      const value = await dsh.readFileBytes(loc.s, loc.p, {}, abort.signal)
      await server.sendBinary(res, 200, inline ? info.mime : 'application/octet-stream', value.data, {
        'Content-Disposition': attachmentHeader(name, inline),
      })
      return true
    }
    return false
  } catch (error) {
    server.sendError(res, error)
    return true
  }
}
