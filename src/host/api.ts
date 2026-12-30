import type { IncomingMessage, ServerResponse } from 'node:http'
import { API_PREFIX, type ModelSelectionDto, type TimelineImageDto } from '../contracts/protocol.ts'
import { workspaceFileInfo } from '../contracts/file-kinds.ts'
import type { MobileWebServer } from './server.ts'
import { HttpError } from './server.ts'
import { DshError } from './dsh.ts'
import { asString, isRecord } from './util.ts'
import { handleStream } from './stream.ts'
import { handleArtifacts } from './artifacts-api.ts'
import { normalizeHistoryPage } from './timeline.ts'

function contentDisposition(name: string, inline: boolean): string {
  const fallback = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_')
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

/**
 * Mobile REST surface. All routes below this point are authenticated by
 * MobileWebServer before they reach this handler. Paths are relative to /api/v1.
 */
export async function handleApi(server: MobileWebServer, req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const dsh = server.dsh
  const path = url.pathname.slice(API_PREFIX.length)
  const method = req.method ?? 'GET'
  let match: RegExpExecArray | null
  try {
    if (server.timelineEngine && await handleStream(server, req, res, url)) return true
    if (await handleArtifacts(server, req, res, url)) return true
    if (path === '/meta' && method === 'GET') {
      server.json(res, 200, server.meta(true))
      return true
    }
    if (path === '/workspaces' && method === 'GET') {
      server.json(res, 200, { items: await dsh.listWorkspaces() })
      return true
    }
    if (path === '/workspaces' && method === 'POST') {
      const body = await server.jsonBody(req, 64 * 1024)
      if (typeof body.path !== 'string') throw new HttpError(400, 'bad_request', '缺少要登记为工作区的目录路径')
      server.json(res, 201, await dsh.createWorkspace(body.path))
      return true
    }
    if ((match = /^\/workspaces\/([^/]+)$/.exec(path)) && (method === 'PATCH' || method === 'DELETE')) {
      const id = decodeURIComponent(match[1]!)
      if (method === 'PATCH') {
        const body = await server.jsonBody(req, 16 * 1024)
        if (typeof body.title !== 'string') throw new HttpError(400, 'bad_request', '缺少工作区名称')
        server.json(res, 200, { workspace: await dsh.renameWorkspace(id, body.title) })
      } else {
        server.json(res, 200, await dsh.deleteWorkspace(id))
      }
      return true
    }
    if (path === '/fs/directories' && method === 'GET') {
      server.json(res, 200, await dsh.browseDirectories(url.searchParams.get('path')))
      return true
    }
    if (path === '/models' && method === 'GET') {
      server.json(res, 200, { catalog: await dsh.modelCatalog() })
      return true
    }
    if (path === '/voice/status' && method === 'GET') {
      server.json(res, 200, await dsh.voiceStatus())
      return true
    }
    if (path === '/voice/transcribe' && method === 'POST') {
      const body = await server.jsonBody(req, 8 * 1024 * 1024)
      if (typeof body.audioBase64 !== 'string' || !body.audioBase64) throw new HttpError(400, 'bad_request', '缺少录音数据')
      if (body.audioBase64.length > 6 * 1024 * 1024) throw new HttpError(413, 'too_large', '录音过长，请缩短后重试')
      const abort = new AbortController()
      const cancel = () => { if (!abort.signal.aborted) abort.abort() }
      res.on('close', () => { if (!res.writableFinished) cancel() })
      req.on('aborted', cancel)
      const result = await dsh.transcribeVoice(body.audioBase64, abort.signal)
      if (res.writableEnded || res.destroyed) return true
      server.json(res, 200, result)
      return true
    }
    if (path === '/presets' && method === 'GET') {
      server.json(res, 200, { items: await dsh.agentPresets() })
      return true
    }
    if (path === '/sessions' && method === 'GET') {
      const items = await dsh.listSessions()
      const query = (url.searchParams.get('q') ?? '').trim()
      if (query) {
        const results = await dsh.searchSessions(query)
        const snippets = new Map(results.map((r) => [r.sessionId, r.snippet]))
        const matched = items.filter((s) => snippets.has(s.id) || s.title.toLowerCase().includes(query.toLowerCase()))
        // Children are never listed as roots on mobile. If a child matches a
        // search, include its parent too so the result stays reachable inside
        // the main conversation rather than appearing as a top-level session.
        const byId = new Map(items.map((s) => [s.id, s]))
        const visibleIds = new Set(matched.map((s) => s.id))
        for (const s of matched) if (s.origin === 'subagent' && s.parentSessionId && byId.has(s.parentSessionId)) visibleIds.add(s.parentSessionId)
        server.json(res, 200, { items: items.filter((s) => visibleIds.has(s.id)).map((s) => ({ ...s, snippet: snippets.get(s.id) })) })
      } else {
        server.json(res, 200, { items })
      }
      return true
    }
    if (path === '/sessions' && method === 'POST') {
      const body = await server.jsonBody(req)
      const created = await dsh.createSession({
        ...(typeof body.workspaceId === 'string' && body.workspaceId ? { workspaceId: body.workspaceId } : {}),
        ...(typeof body.cwd === 'string' && body.cwd ? { cwd: body.cwd } : {}),
        ...(typeof body.agentPreset === 'string' && body.agentPreset ? { agentPreset: body.agentPreset } : {}),
      })
      server.json(res, 201, created)
      return true
    }
    if ((match = /^\/sessions\/([^/]+)$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      const items = await dsh.listSessions()
      const session = items.find((s) => s.id === id)
      if (!session) throw new DshError('session/not-found', 404, '会话不存在或已删除')
      const state = await dsh.sessionState(id).catch(() => undefined)
      server.json(res, 200, { session: { ...session, running: state?.running ?? session.running, active: state?.active, pendingInput: state?.pendingInput ?? [] }, ...(state ? { state } : {}) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/rename$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const body = await server.jsonBody(req)
      const title = asString(body.title).trim().slice(0, 300)
      if (!title) throw new HttpError(400, 'bad_request', '标题不能为空')
      server.json(res, 200, await dsh.renameSession(id, title))
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/fork$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const body = await server.jsonBody(req)
      const atSeq = typeof body.atSeq === 'number' && Number.isInteger(body.atSeq) ? body.atSeq : undefined
      server.json(res, 201, { sessionId: await dsh.forkSession(id, atSeq) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/model$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const body = await server.jsonBody(req)
      if (typeof body.provider !== 'string' || typeof body.model !== 'string') throw new HttpError(400, 'bad_request', '缺少 provider 或 model')
      const selection: ModelSelectionDto = { provider: body.provider, model: body.model, ...(typeof body.reasoningEffort === 'string' ? { reasoningEffort: body.reasoningEffort } : {}) }
      server.json(res, 200, { selected: await dsh.selectModel(id, selection) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/prompt$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const body = await server.jsonBody(req)
      const mode = body.mode === 'steer' ? 'steer' : 'queue'
      const content: unknown[] = []
      if (typeof body.text === 'string' && body.text.trim()) content.push({ type: 'text', text: body.text })
      if (Array.isArray(body.content)) {
        for (const item of body.content) {
          if (isRecord(item) && item.type === 'file' && typeof item.receiptId === 'string' && item.receiptId) content.push({ type: 'file', receiptId: item.receiptId })
        }
      }
      if (Array.isArray(body.receiptIds)) {
        for (const receiptId of body.receiptIds) if (typeof receiptId === 'string' && receiptId) content.push({ type: 'file', receiptId })
      }
      if (!content.length) throw new HttpError(400, 'bad_request', '消息不能为空')
      const result = await dsh.prompt(id, content, mode, typeof body.requestId === 'string' && body.requestId ? body.requestId : undefined)
      server.json(res, 202, result)
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/attachments$/.exec(path)) && method === 'POST') {
      const sessionId = decodeURIComponent(match[1]!)
      const rawName = (url.searchParams.get('name') ?? 'file').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').trim().slice(0, 180) || 'file'
      const mediaType = (url.searchParams.get('mediaType') ?? '').trim().toLowerCase().slice(0, 80)
      const abort = new AbortController()
      res.on('close', () => { if (!res.writableFinished) abort.abort() })
      const input = req
      const bytes = (async function* () { for await (const chunk of input) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array) })()
      const result = await dsh.uploadAttachment(sessionId, rawName, mediaType || undefined, bytes, abort.signal)
      if (!result.receiptId) throw new HttpError(400, 'bad_request', '宿主没有返回上传凭证')
      server.json(res, 201, { attachment: result })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/cancel$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      await dsh.cancel(id)
      server.json(res, 200, { ok: true })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/interactions\/([^/]+)\/answer$/.exec(path)) && method === 'POST') {
      const sessionId = decodeURIComponent(match[1]!)
      const interactionId = decodeURIComponent(match[2]!)
      const body = await server.jsonBody(req)
      const rawAnswers = Array.isArray(body.answers) ? body.answers : []
      const answers = rawAnswers.filter(isRecord).map((a) => ({
        id: asString(a.id),
        selected: Array.isArray(a.selected) ? a.selected.filter((x): x is string => typeof x === 'string') : [],
        ...(typeof a.custom === 'string' && a.custom.trim() ? { custom: a.custom.trim() } : {}),
      })).filter((a) => a.id)
      if (!answers.length) throw new HttpError(400, 'bad_request', '回答不能为空')
      const live = server.interactions?.respond(sessionId, interactionId, answers) === true
      if (live) {
        server.json(res, 200, { ok: true, mode: 'live' })
        return true
      }
      const accepted = await dsh.answerQuestion(sessionId, interactionId, answers)
      if (!accepted) throw new HttpError(409, 'conflict', '该问题已回答、已过期，或需要在电脑端处理')
      server.json(res, 200, { ok: true, mode: 'continued' })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/queue\/([^/]+)$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const itemId = decodeURIComponent(match[2]!)
      const body = await server.jsonBody(req)
      const action = body.action
      if (action === 'remove' || action === 'steer') {
        await dsh.updateQueue(id, itemId, { kind: action })
      } else if (isRecord(action) && action.kind === 'edit' && typeof action.text === 'string') {
        await dsh.updateQueue(id, itemId, { kind: 'edit', content: [{ type: 'text', text: action.text }] })
      } else {
        throw new HttpError(400, 'bad_request', '不支持的队列操作')
      }
      server.json(res, 200, { ok: true })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/history$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      const before = Number(url.searchParams.get('before'))
      if (!Number.isSafeInteger(before) || before <= 0) throw new HttpError(400, 'bad_request', 'before 必须是有效的历史位置')
      const maxMessages = Math.min(200, Math.max(20, Math.floor(Number(url.searchParams.get('limit') ?? '80') || 80)))
      server.json(res, 200, normalizeHistoryPage(await dsh.historyPage(id, before, maxMessages)))
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/files$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      server.json(res, 200, { listing: await dsh.listFiles(id, url.searchParams.get('path') ?? '.') })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/resolve-link$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      server.json(res, 200, { target: await dsh.resolveWorkspaceLink(id, url.searchParams.get('href') ?? '') })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/files\/content$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      const filePath = url.searchParams.get('path') ?? ''
      const offset = Math.max(1, Math.floor(Number(url.searchParams.get('offset') ?? '1') || 1))
      const limit = Math.min(2000, Math.max(1, Math.floor(Number(url.searchParams.get('limit') ?? '1200') || 1200)))
      const abort = new AbortController()
      res.on('close', () => { if (!res.writableFinished) abort.abort() })
      const content = await dsh.readWorkspaceText(id, filePath, { offset, limit }, abort.signal)
      server.json(res, 200, { content, path: filePath, info: workspaceFileInfo(filePath) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/files\/raw$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      const filePath = url.searchParams.get('path') ?? ''
      const download = url.searchParams.get('download') === '1'
      const abort = new AbortController()
      res.on('close', () => { if (!res.writableFinished) abort.abort() })
      const value = await dsh.readWorkspaceBytes(id, filePath, abort.signal)
      if (abort.signal.aborted) return true
      const info = workspaceFileInfo(filePath)
      const inline = !download && (info.kind === 'image' || info.kind === 'pdf')
      const name = filePath.split('/').pop() || 'file'
      await server.sendBinary(res, 200, inline ? info.mime : 'application/octet-stream', value.data, {
        'Content-Disposition': contentDisposition(name, inline),
        ...(inline ? { 'Cache-Control': 'private, max-age=31536000, immutable' } : {}),
      })
      return true
    }
    if ((match = /^\/attachments\/([^/]+)$/.exec(path)) && method === 'GET') {
      const attachmentId = decodeURIComponent(match[1]!)
      const q = url.searchParams
      const mediaType = (q.get('mediaType') ?? '').toLowerCase()
      const bytes = Number(q.get('bytes')); const width = Number(q.get('width')); const height = Number(q.get('height'))
      const ow = Number(q.get('originalWidth') ?? '0'); const oh = Number(q.get('originalHeight') ?? '0')
      if (!/^[A-Za-z0-9._:-]{1,200}$/.test(attachmentId) || !/^image\/(png|jpeg|webp|gif)$/.test(mediaType) || ![bytes, width, height].every((n) => Number.isInteger(n) && n > 0)) throw new HttpError(400, 'bad_request', '附件引用无效')
      const ref: TimelineImageDto = { attachmentId, mediaType, bytes, width, height, ...(q.get('name') ? { name: q.get('name')!.slice(0, 180) } : {}), ...(Number.isInteger(ow) && ow > 0 && Number.isInteger(oh) && oh > 0 ? { originalDimensions: { width: ow, height: oh } } : {}) }
      const value = await dsh.readImageAttachment(ref)
      const abort = new AbortController()
      res.on('close', () => { if (!res.writableFinished) abort.abort() })
      await server.sendBinary(res, 200, mediaType, value.data, {
        'Content-Disposition': contentDisposition(ref.name || 'image', true),
        'Cache-Control': 'private, max-age=31536000, immutable',
      })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/commands$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      server.json(res, 200, { items: await dsh.listCommands(id) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/command$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const body = await server.jsonBody(req)
      const line = asString(body.line).trim()
      if (!line.startsWith('/')) throw new HttpError(400, 'bad_request', '命令必须以 / 开头')
      const receiptIds = Array.isArray(body.receiptIds) ? body.receiptIds.filter((x): x is string => typeof x === 'string' && Boolean(x)) : []
      const result = await dsh.executeCommand(id, line, receiptIds)
      if (!result) throw new HttpError(400, 'bad_request', '未识别的命令，或该命令需要桌面端交互界面')
      server.json(res, 200, result)
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/refs$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      const q = (url.searchParams.get('q') ?? '').slice(0, 200)
      server.json(res, 200, { items: await dsh.referenceCandidates(id, q) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/optimize-prompt$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const body = await server.jsonBody(req, 128 * 1024)
      if (typeof body.draft !== 'string') throw new HttpError(400, 'bad_request', '缺少需要优化的提示词')
      const abort = new AbortController()
      const cancel = () => { if (!abort.signal.aborted) abort.abort() }
      res.on('close', () => { if (!res.writableFinished) cancel() })
      req.on('aborted', cancel)
      const result = await dsh.optimizePrompt(id, body.draft, abort.signal)
      if (res.writableEnded || res.destroyed) return true
      server.json(res, 200, { ok: true, ...result })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/jobs$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      server.json(res, 200, { items: await dsh.listJobs(id) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/jobs\/([^/]+)\/output$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      const jobId = decodeURIComponent(match[2]!)
      const from = Math.max(0, Math.floor(Number(url.searchParams.get('from') ?? '0') || 0))
      server.json(res, 200, await dsh.readJobOutput(id, jobId, from))
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/jobs\/([^/]+)\/kill$/.exec(path)) && method === 'POST') {
      const id = decodeURIComponent(match[1]!)
      const jobId = decodeURIComponent(match[2]!)
      server.json(res, 200, { ok: true, result: await dsh.killJob(id, jobId) })
      return true
    }
    if ((match = /^\/sessions\/([^/]+)\/subagents$/.exec(path)) && method === 'GET') {
      const id = decodeURIComponent(match[1]!)
      server.json(res, 200, { items: await dsh.subagentCatalog(id) })
      return true
    }
    return false
  } catch (error) {
    server.sendError(res, error)
    return true
  }
}
