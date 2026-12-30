import type {
  ArtifactManifestDto, ArtifactRefDto, DeviceView, ModelCatalogDto, ModelSelectionDto,
  SessionSummaryDto, StreamFrame, TimelineItemDto, TimelinePatch, TimelineSnapshotDto,
  TimelineStateDto, TimelineImageDto, VoiceStatusDto, VoiceTranscriptionDto, WorkspaceDto,
} from '../contracts/protocol.ts'

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

let unauthorizedHandler: (() => void) | undefined
export function onUnauthorized(fn: () => void): void { unauthorizedHandler = fn }

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers)
  let body = init.body
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(init.json)
  }
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, { ...init, headers, body, credentials: 'same-origin', cache: 'no-store' })
  } catch (error) {
    if ((error as any)?.name === 'AbortError') throw error
    throw new ApiError(0, 'network', '无法连接到 DSH，请检查网络后重试')
  }
  const text = await response.text()
  let data: any = {}
  if (text) { try { data = JSON.parse(text) } catch { /* non-json */ } }
  if (!response.ok) {
    const err = data?.error ?? {}
    if (response.status === 401) unauthorizedHandler?.()
    throw new ApiError(response.status, err.code ?? 'http', err.message ?? `请求失败 (${response.status})`)
  }
  return data as T
}

export interface BootMeta {
  service: string
  version: string
  authenticated: boolean
  capabilities: { protocol: number; host: Record<string, boolean>; preview: Record<string, boolean> }
  config?: { publicUrl?: string; localUrl?: string }
}

export const getSessionAuth = () => api<{ authenticated: boolean; device: DeviceView; meta: BootMeta }>('/auth/session')
export const redeemTicket = (ticket: string) => api<{ ok: boolean; device: DeviceView }>('/auth/redeem', { method: 'POST', json: { ticket, platform: navigator.platform || 'web', name: deviceName() } })
export const logout = () => api<{ ok: boolean }>('/auth/logout', { method: 'POST' })
export const listSessions = (query = '') => api<{ items: (SessionSummaryDto & { snippet?: string })[] }>(`/sessions${query ? `?q=${encodeURIComponent(query)}` : ''}`)
export const listWorkspaces = () => api<{ items: WorkspaceDto[] }>('/workspaces')
export const createWorkspace = (path: string) => api<{ workspace: WorkspaceDto; created: boolean }>('/workspaces', { method: 'POST', json: { path } })
export const renameWorkspace = (workspaceId: string, title: string) => api<{ workspace: WorkspaceDto }>(`/workspaces/${encodeURIComponent(workspaceId)}`, { method: 'PATCH', json: { title } })
export const deleteWorkspace = (workspaceId: string) => api<{ deleted: boolean }>(`/workspaces/${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })
export interface ComputerDirectoryRow { name: string; path: string; hidden: boolean }
export interface ComputerDirectoryListing { path: string; home: string; roots: ComputerDirectoryRow[]; crumbs: ComputerDirectoryRow[]; entries: ComputerDirectoryRow[]; truncated: boolean }
export const listComputerDirectories = (path?: string) => api<ComputerDirectoryListing>(`/fs/directories${path !== undefined ? `?path=${encodeURIComponent(path)}` : ''}`)
export const createSession = (body: { workspaceId?: string; cwd?: string; agentPreset?: string } = {}) => api<{ sessionId: string }>('/sessions', { method: 'POST', json: body })
export const renameSession = (id: string, title: string) => api<{ title: string }>(`/sessions/${encodeURIComponent(id)}/rename`, { method: 'POST', json: { title } })
export const forkSession = (id: string) => api<{ sessionId: string }>(`/sessions/${encodeURIComponent(id)}/fork`, { method: 'POST', json: {} })
export const getModels = () => api<{ catalog: ModelCatalogDto }>('/models')
export interface CommandInfo { name: string; description: string; inputHint?: string; acceptsAttachments?: boolean }
export const getCommands = (sessionId: string) => api<{ items: CommandInfo[] }>(`/sessions/${encodeURIComponent(sessionId)}/commands`)
export const executeCommand = (sessionId: string, line: string, receiptIds: string[] = []) => api<{ commandId?: string; result?: { kind?: string; text?: string } }>(`/sessions/${encodeURIComponent(sessionId)}/command`, { method: 'POST', json: { line, receiptIds } })
export const getPresets = () => api<{ items: { id: string; name?: string; description?: string }[] }>('/presets')
export const getReferences = (sessionId: string, query: string) => api<{ items: { path: string; kind?: string }[] }>(`/sessions/${encodeURIComponent(sessionId)}/refs?q=${encodeURIComponent(query)}`)
export interface WorkspaceFileEntry { name: string; type: 'file' | 'directory' | 'other'; size?: number }
export interface WorkspaceListing { path: string; entries: WorkspaceFileEntry[]; truncated: boolean }
export const listWorkspaceFiles = (sessionId: string, path = '.') => api<{ listing: WorkspaceListing }>(`/sessions/${encodeURIComponent(sessionId)}/files?path=${encodeURIComponent(path)}`)
export interface ConversationLinkTarget { path: string; name: string; bytes?: number }
/** Resolve a local Markdown link to a file inside the current session workspace. */
export const resolveConversationLink = (sessionId: string, href: string) => api<{ target: ConversationLinkTarget }>(`/sessions/${encodeURIComponent(sessionId)}/resolve-link?href=${encodeURIComponent(href)}`)
export const getWorkspaceFileText = (sessionId: string, path: string, offset = 1, limit = 1200) => api<{ content: { absolutePath: string; version: string; bytes?: number; offset: number; lines: number; text: string; eof: boolean }; path: string; info: { ext: string; kind: string; mime: string; isText: boolean } }>(`/sessions/${encodeURIComponent(sessionId)}/files/content?path=${encodeURIComponent(path)}&offset=${offset}&limit=${limit}`)
export const workspaceFileRawUrl = (sessionId: string, path: string, download = false) => `/api/v1/sessions/${encodeURIComponent(sessionId)}/files/raw?path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`
export const getHistory = (sessionId: string, before: number, limit = 80) => api<{ items: TimelineItemDto[]; hasMore: boolean; oldestSeq?: number }>(`/sessions/${encodeURIComponent(sessionId)}/history?before=${before}&limit=${limit}`)
/** Build an authenticated same-origin URL for a durable image embedded in a timeline item. */
export function timelineImageUrl(image: TimelineImageDto): string {
  const q = new URLSearchParams({ mediaType: image.mediaType, bytes: String(image.bytes), width: String(image.width), height: String(image.height) })
  if (image.name) q.set('name', image.name)
  if (image.originalDimensions) { q.set('originalWidth', String(image.originalDimensions.width)); q.set('originalHeight', String(image.originalDimensions.height)) }
  return `/api/v1/attachments/${encodeURIComponent(image.attachmentId)}?${q}`
}
export interface BackgroundJob { id: string; kind: string; label: string; status: string; progress?: string; detail?: string; exitCode?: number; startedAt: number; finishedAt?: number; totalOutputBytes?: number; owner?: string }
export const getJobs = (sessionId: string) => api<{ items: BackgroundJob[] }>(`/sessions/${encodeURIComponent(sessionId)}/jobs`)
export const getJobOutput = (sessionId: string, jobId: string, from = 0) => api<{ chunks: { at: number; text: string; channel?: string; gapBefore?: boolean }[]; next: number }>(`/sessions/${encodeURIComponent(sessionId)}/jobs/${encodeURIComponent(jobId)}/output?from=${from}`)
export const killJob = (sessionId: string, jobId: string) => api<{ ok: boolean; result?: unknown }>(`/sessions/${encodeURIComponent(sessionId)}/jobs/${encodeURIComponent(jobId)}/kill`, { method: 'POST', json: {} })
export const getSubagents = (sessionId: string) => api<{ items: Record<string, unknown>[] }>(`/sessions/${encodeURIComponent(sessionId)}/subagents`)
export const selectModel = (id: string, selection: ModelSelectionDto) => api<{ selected: ModelSelectionDto }>(`/sessions/${encodeURIComponent(id)}/model`, { method: 'POST', json: selection })
export const sendPrompt = (id: string, text: string, mode: 'queue' | 'steer' = 'queue', receiptIds: string[] = []) => api<{ accepted: boolean; requestId: string }>(`/sessions/${encodeURIComponent(id)}/prompt`, { method: 'POST', json: { text, mode, receiptIds } })
export interface PromptOptimizationResult { ok: true; text: string; model: string; outputTokens?: number }
/** Rewrite the draft with the conversation's current model; this side-call never sends a chat message. */
export const optimizePrompt = (sessionId: string, draft: string, signal?: AbortSignal) => api<PromptOptimizationResult>(`/sessions/${encodeURIComponent(sessionId)}/optimize-prompt`, { method: 'POST', json: { draft }, ...(signal ? { signal } : {}) })
/** PC voice-input availability; `enabled:false` means DSH has no voice bundle mounted. */
export const getVoiceStatus = (signal?: AbortSignal) => api<VoiceStatusDto>('/voice/status', { ...(signal ? { signal } : {}) })
/** Upload one complete PCM16 WAV to the paired PC's selected DSH transcription provider. */
export const transcribeVoice = (audioBase64: string, signal?: AbortSignal) => api<VoiceTranscriptionDto>('/voice/transcribe', { method: 'POST', json: { audioBase64 }, ...(signal ? { signal } : {}) })
export const cancelTurn = (id: string) => api<{ ok: boolean }>(`/sessions/${encodeURIComponent(id)}/cancel`, { method: 'POST', json: {} })
export const updateQueue = (id: string, itemId: string, action: 'remove' | 'steer' | { kind: 'edit'; text: string }) => api<{ ok: boolean }>(`/sessions/${encodeURIComponent(id)}/queue/${encodeURIComponent(itemId)}`, { method: 'POST', json: { action } })
export const answerInteraction = (sessionId: string, interactionId: string, answers: { id: string; selected: string[]; custom?: string }[]) => api<{ ok: boolean; mode: string }>(`/sessions/${encodeURIComponent(sessionId)}/interactions/${encodeURIComponent(interactionId)}/answer`, { method: 'POST', json: { answers } })
export const listArtifacts = (id: string) => api<{ items: ArtifactRefDto[] }>(`/sessions/${encodeURIComponent(id)}/artifacts`)
export const getArtifactManifest = (id: string) => api<ArtifactManifestDto>(`/artifacts/${encodeURIComponent(id)}`)
export const getArtifactText = (id: string, offset = 1, limit = 400) => api<{ content: { text: string; lines: number; eof: boolean; offset: number; absolutePath: string; version: string }; category: string; ext: string; name: string }>(`/artifacts/${encodeURIComponent(id)}/text?offset=${offset}&limit=${limit}`)
export const getArtifactDiff = (id: string) => api<{ diff: any }>(`/artifacts/${encodeURIComponent(id)}/diff`)

export interface StagedAttachment {
  receiptId: string
  type: 'image' | 'file'
  name: string
  mediaType: string
  bytes: number
  width?: number
  height?: number
}

/** Streams raw file bytes to the Host upload bridge with progress and cancellation. */
export function uploadAttachment(sessionId: string, file: File, onProgress?: (ratio: number) => void, signal?: AbortSignal): Promise<StagedAttachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/v1/sessions/${encodeURIComponent(sessionId)}/attachments?name=${encodeURIComponent(file.name || 'file')}&mediaType=${encodeURIComponent(file.type || '')}`, true)
    xhr.withCredentials = true
    xhr.responseType = 'json'
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) onProgress?.(ev.loaded / ev.total) }
    xhr.onerror = () => reject(new ApiError(0, 'network', '上传中断，请检查网络后重试'))
    xhr.onabort = () => reject(new ApiError(0, 'aborted', '上传已取消'))
    xhr.onload = () => {
      const data = xhr.response ?? {}
      if (xhr.status >= 200 && xhr.status < 300 && data.attachment?.receiptId) resolve(data.attachment as StagedAttachment)
      else {
        if (xhr.status === 401) unauthorizedHandler?.()
        reject(new ApiError(xhr.status, data?.error?.code ?? 'http', data?.error?.message ?? `上传失败 (${xhr.status})`))
      }
    }
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(file)
  })
}

export interface StreamHandle {
  close(): void
}

/** EventSource-based resumable transport. A reconnect always replaces state from a fresh snapshot. */
export function connectStream(sessionId: string, handlers: {
  onFrame(frame: StreamFrame): void
  onConnection(state: 'connecting' | 'open' | 'retrying'): void
}): StreamHandle {
  let source: EventSource | undefined
  let retryTimer: number | undefined
  let attempts = 0
  let closed = false
  const connect = () => {
    if (closed) return
    handlers.onConnection(attempts === 0 ? 'connecting' : 'retrying')
    source = new EventSource(`/api/v1/sessions/${encodeURIComponent(sessionId)}/stream`, { withCredentials: true })
    source.onopen = () => { attempts = 0; handlers.onConnection('open') }
    const on = (name: StreamFrame['type']) => (event: MessageEvent) => {
      try {
        const frame = JSON.parse(event.data) as StreamFrame
        if (frame.type === name) handlers.onFrame(frame)
      } catch { /* ignore malformed frame */ }
    }
    for (const name of ['snapshot', 'patch', 'state', 'artifacts', 'heartbeat', 'error'] as const) source.addEventListener(name, on(name) as EventListener)
    source.onerror = () => {
      if (closed) return
      source?.close()
      source = undefined
      handlers.onConnection('retrying')
      attempts += 1
      const delay = Math.min(8000, 500 * 2 ** Math.min(attempts, 4))
      window.clearTimeout(retryTimer)
      retryTimer = window.setTimeout(connect, delay)
    }
  }
  connect()
  return { close() { closed = true; window.clearTimeout(retryTimer); source?.close() } }
}

export function deviceName(): string {
  const ua = navigator.userAgent
  if (/iPhone/i.test(ua)) return 'iPhone'
  if (/iPad/i.test(ua)) return 'iPad'
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android 手机' : 'Android 平板'
  if (/Macintosh/i.test(ua)) return 'Mac'
  if (/Windows/i.test(ua)) return 'Windows'
  return '移动设备'
}

export function applySnapshot(current: TimelineSnapshotDto | null, incoming: TimelineSnapshotDto): TimelineSnapshotDto {
  return { ...incoming, state: { ...incoming.state, revision: incoming.revision } }
}

/** Prepend an older page without disturbing live items, revisions, or streaming state. */
export function prependHistory(snapshot: TimelineSnapshotDto, incoming: { items: TimelineItemDto[]; hasMore: boolean; oldestSeq?: number }): TimelineSnapshotDto {
  const exists = new Set(snapshot.items.map((x) => x.id))
  const older = incoming.items.filter((x) => !exists.has(x.id))
  if (incoming.oldestSeq === undefined) return { ...snapshot, hasMore: false }
  if (snapshot.oldestSeq !== undefined && incoming.oldestSeq >= snapshot.oldestSeq) return { ...snapshot, hasMore: false }
  return { ...snapshot, items: [...older, ...snapshot.items], oldestSeq: incoming.oldestSeq, hasMore: incoming.hasMore }
}

export function applyPatch(snapshot: TimelineSnapshotDto, revision: number, ops: TimelinePatch[]): TimelineSnapshotDto {
  if (revision <= snapshot.revision) return snapshot
  let items = snapshot.items.slice()
  const index = new Map(items.map((x, i) => [x.id, i]))
  let changed = false
  for (const op of ops) {
    if (op.op === 'clear') { items = []; index.clear(); changed = true }
    else if (op.op === 'upsert') {
      const pos = index.get(op.item.id)
      if (pos === undefined) { index.set(op.item.id, items.length); items.push({ ...op.item }) }
      else items[pos] = { ...op.item }
      changed = true
    } else if (op.op === 'remove') {
      const pos = index.get(op.id)
      if (pos !== undefined) { items.splice(pos, 1); index.clear(); items.forEach((x, i) => index.set(x.id, i)); changed = true }
    } else if (op.op === 'stream') {
      const pos = index.get(op.itemId)
      if (pos !== undefined) {
        const item = items[pos]!
        items[pos] = { ...item, text: (item.text ?? '') + op.delta, streaming: true }
        changed = true
      }
    }
  }
  return changed ? { ...snapshot, revision, items } : { ...snapshot, revision }
}

export function applyState(snapshot: TimelineSnapshotDto, revision: number, state: TimelineStateDto): TimelineSnapshotDto {
  return { ...snapshot, revision: Math.max(snapshot.revision, revision), state: { ...state, revision: Math.max(snapshot.revision, revision) } }
}

export function itemKey(item: TimelineItemDto): string { return item.id }
