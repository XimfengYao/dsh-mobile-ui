import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  type ArtifactRefDto,
  type ModelSelectionDto,
  type PendingInteractionDto,
  type QueueItemDto,
  type StreamFrame,
  type TimelineItemDto,
  type TimelineImageDto,
  type TimelinePatch,
  type TimelineSnapshotDto,
  type TimelineStateDto,
  type ToolItemDto,
  type UsageDto,
} from '../contracts/protocol.ts'
import type { DshAdapter, FollowFrameLike } from './dsh.ts'
import type { InteractionBridge } from './interactions.ts'
import type { MobileWebServer } from './server.ts'
import { asNumber, asString, isRecord } from './util.ts'

interface StreamingAttempt {
  id: string
  turn: number
  step: number
  items: Map<number, { id: string; channel: 'text' | 'reasoning' }>
}

interface ReducerResult {
  ops: TimelinePatch[]
}

const MAX_TOOL_PREVIEW = 160_000

/** Oldest durable event seq carried by a controller records window. */
export function oldestEventSeq(records: unknown[]): number | undefined {
  let oldest: number | undefined
  for (const record of records) {
    if (!isRecord(record) || record.type !== 'event' || !isRecord(record.event)) continue
    const seq = asNumber(record.event.seq, -1)
    if (seq >= 0 && (oldest === undefined || seq < oldest)) oldest = seq
  }
  return oldest
}

/**
 * Projects DSH's durable session log and transient assistant stream into the
 * mobile timeline. This is the only module that understands DSH event names;
 * the browser consumes stable TimelineItem DTOs.
 */
export class TimelineReducer {
  readonly items: TimelineItemDto[] = []
  private readonly byId = new Map<string, TimelineItemDto>()
  private readonly attempts = new Map<string, StreamingAttempt>()
  private readonly callToItem = new Map<string, string>()
  private readonly toolTurn = new Map<string, number>()

  loadSnapshot(records: unknown[]): void {
    this.items.length = 0
    this.byId.clear()
    this.attempts.clear()
    this.callToItem.clear()
    this.toolTurn.clear()
    for (const record of records) {
      if (!isRecord(record) || record.type !== 'event' || !isRecord(record.event)) continue
      this.handleEvent(record.event)
    }
  }

  restoreActiveAttempt(active: unknown): ReducerResult {
    const result: ReducerResult = { ops: [] }
    if (!isRecord(active)) return result
    const attemptId = asString(active.attemptId)
    const stream = Array.isArray(active.stream) ? active.stream : []
    if (!attemptId || !stream.length) return result
    this.ensureAttempt(attemptId, asNumber(active.turn), asNumber(active.step))
    for (const entry of stream) {
      if (!isRecord(entry) || !isRecord(entry.chunk)) continue
      const chunk = entry.chunk
      const res = this.handleChunk(attemptId, chunk, asNumber(entry.time))
      result.ops.push(...res.ops)
    }
    return result
  }

  handleEvent(event: Record<string, unknown>): ReducerResult {
    const type = asString(event.type)
    const seq = asNumber(event.seq)
    const time = asNumber(event.time)
    const ops: TimelinePatch[] = []
    switch (type) {
      case 'user/message':
        this.userMessage(event, ops)
        break
      case 'assistant/message':
        this.assistantMessage(event, seq, time, ops)
        break
      case 'tool/call':
        this.toolCall(event, seq, time, ops)
        break
      case 'tool/result':
        this.toolResult(event, seq, time, ops)
        break
      case 'turn/end':
        this.turnEnd(event, ops)
        break
      case 'assistant/attempt':
        // Interrupted attempt is already represented by its transcript/projections.
        break
      default:
        // Unknown/plugin-specific events are deliberately ignored. They remain
        // available in DSH; mobile extensions can register dedicated reducers.
        break
    }
    return { ops }
  }

  handleStreamFrame(frame: Record<string, unknown>): ReducerResult {
    const ops: TimelinePatch[] = []
    const type = asString(frame.type)
    const attemptId = asString(frame.attemptId)
    if (type === 'start') {
      this.ensureAttempt(attemptId, asNumber(frame.turn), asNumber(frame.step))
    } else if (type === 'chunk' && isRecord(frame.chunk)) {
      const res = this.handleChunk(attemptId, frame.chunk, asNumber(frame.time))
      ops.push(...res.ops)
    } else if (type === 'end') {
      const outcome = isRecord(frame.outcome) ? frame.outcome : {}
      if (outcome.kind === 'abandoned') this.removeAttempt(attemptId, ops)
    }
    return { ops }
  }

  private ensureAttempt(id: string, turn: number, step: number): StreamingAttempt {
    let a = this.attempts.get(id)
    if (!a) {
      a = { id, turn, step, items: new Map() }
      this.attempts.set(id, a)
    }
    return a
  }

  private handleChunk(attemptId: string, chunk: Record<string, unknown>, time: number): ReducerResult {
    const ops: TimelinePatch[] = []
    if (!attemptId) return { ops }
    let attempt = this.attempts.get(attemptId)
    if (!attempt) attempt = this.ensureAttempt(attemptId, 0, 0)
    const type = asString(chunk.type)
    const index = asNumber(chunk.index, -1)
    if (type === 'block-start') {
      const blockType = asString(chunk.blockType)
      if (blockType === 'text' || blockType === 'reasoning') {
        this.ensureLiveItem(attempt, index, blockType === 'reasoning' ? 'reasoning' : 'text', time, ops)
      }
    } else if (type === 'text-delta' || type === 'reasoning-delta') {
      const channel = type === 'reasoning-delta' ? 'reasoning' : 'text'
      const delta = asString(chunk.text)
      if (!delta) return { ops }
      const entry = this.ensureLiveItem(attempt, index, channel, time, ops)
      const item = this.byId.get(entry.id)
      if (item) {
        item.text = (item.text ?? '') + delta
        ops.push({ op: 'stream', itemId: entry.id, channel, delta })
      }
    }
    return { ops }
  }

  private ensureLiveItem(attempt: StreamingAttempt, index: number, channel: 'text' | 'reasoning', time: number, ops: TimelinePatch[]): { id: string; channel: 'text' | 'reasoning' } {
    const existing = attempt.items.get(index)
    if (existing) return existing
    const id = `live:${attempt.id}:${index}`
    const item: TimelineItemDto = {
      id,
      kind: channel === 'reasoning' ? 'reasoning' : 'assistant',
      turn: attempt.turn,
      step: attempt.step,
      time,
      text: '',
      streaming: true,
    }
    const entry = { id, channel }
    attempt.items.set(index, entry)
    this.upsert(item, ops)
    return entry
  }

  private removeAttempt(attemptId: string, ops: TimelinePatch[]): void {
    const attempt = this.attempts.get(attemptId)
    if (!attempt) return
    for (const entry of attempt.items.values()) this.remove(entry.id, ops)
    this.attempts.delete(attemptId)
  }

  private removeAttemptsFor(turn: number, step: number, ops: TimelinePatch[]): void {
    for (const [id, attempt] of [...this.attempts]) {
      if (attempt.turn === turn && attempt.step === step) this.removeAttempt(id, ops)
    }
  }

  private upsert(item: TimelineItemDto, ops: TimelinePatch[]): void {
    const existing = this.byId.get(item.id)
    if (existing) {
      const index = this.items.indexOf(existing)
      if (index >= 0) this.items[index] = item
    } else {
      this.items.push(item)
    }
    this.byId.set(item.id, item)
    ops.push({ op: 'upsert', item })
  }

  private update(item: TimelineItemDto, ops: TimelinePatch[]): void {
    const index = this.items.findIndex((x) => x.id === item.id)
    if (index >= 0) this.items[index] = item
    else this.items.push(item)
    this.byId.set(item.id, item)
    ops.push({ op: 'upsert', item })
  }

  private remove(id: string, ops: TimelinePatch[]): void {
    if (!this.byId.has(id)) return
    this.byId.delete(id)
    const index = this.items.findIndex((x) => x.id === id)
    if (index >= 0) this.items.splice(index, 1)
    ops.push({ op: 'remove', id })
  }

  private userMessage(event: Record<string, unknown>, ops: TimelinePatch[]): void {
    const data = isRecord(event.data) ? event.data : {}
    // user/message persists the UserMessage itself as its data.
    const message = isRecord(data.message) ? data.message : data
    if (!Array.isArray(message.content)) return
    const source = isRecord(message.source) ? message.source : {}
    const sourceKind = asString(source.kind)
    // Runtime context, skill catalogs, time reminders and goal injections are
    // model-visible user-role messages, not something the human typed.
    if (sourceKind !== 'user' && sourceKind !== 'user-question-reply') return
    let text = contentText(message.content)
    if (sourceKind === 'user-question-reply') {
      const formatted = formatQuestionReply(message.content)
      if (formatted) text = formatted
    }
    const images = timelineImages(message.content)
    if (!text.trim() && !images.length) return
    const item: TimelineItemDto = {
      id: `user:${asNumber(event.seq)}:${asString(message.id) || 'msg'}`,
      kind: 'user',
      seq: asNumber(event.seq),
      time: asNumber(event.time),
      messageId: asString(message.id) || undefined,
      text,
      ...(images.length ? { images } : {}),
      meta: { source: sourceKind || 'user' },
    }
    this.upsert(item, ops)
  }

  private assistantMessage(event: Record<string, unknown>, seq: number, time: number, ops: TimelinePatch[]): void {
    const data = isRecord(event.data) ? event.data : {}
    const turn = asNumber(data.turn)
    const step = asNumber(data.step)
    this.removeAttemptsFor(turn, step, ops)
    const message = isRecord(data.message) ? data.message : {}
    const content = Array.isArray(message.content) ? message.content : []
    let visible = 0
    content.forEach((block, index) => {
      if (!isRecord(block)) return
      const type = block.type
      if (type !== 'text' && type !== 'reasoning') return
      const text = asString(block.text)
      if (!text.trim()) return
      visible += 1
      const id = `msg:${seq}:${index}`
      const item: TimelineItemDto = {
        id,
        kind: type === 'reasoning' ? 'reasoning' : 'assistant',
        turn,
        step,
        seq,
        time,
        messageId: asString(message.id) || undefined,
        text,
        streaming: false,
      }
      this.upsert(item, ops)
    })
    if (!visible) return
  }

  private toolCall(event: Record<string, unknown>, seq: number, time: number, ops: TimelinePatch[]): void {
    const data = isRecord(event.data) ? event.data : {}
    const callId = asString(data.callId) || `call-${seq}`
    const existingId = this.callToItem.get(callId)
    const existing = existingId ? this.byId.get(existingId) : undefined
    const args = typeof data.arguments === 'string' ? data.arguments : safeStringify(data.arguments)
    const tool: ToolItemDto = {
      callId,
      name: asString(data.name, 'tool'),
      arguments: args,
      status: existing?.tool?.status === 'success' || existing?.tool?.status === 'error' ? existing.tool.status : 'running',
      ...(existing?.tool?.resultPreview ? { resultPreview: existing.tool.resultPreview, resultIsError: existing.tool.resultIsError } : {}),
    }
    const item: TimelineItemDto = {
      id: `tool:${callId}`,
      kind: 'tool',
      turn: asNumber(data.turn),
      step: asNumber(data.step),
      seq,
      time,
      tool,
    }
    this.callToItem.set(callId, item.id)
    this.toolTurn.set(item.id, asNumber(data.turn))
    this.upsert(item, ops)
  }

  private toolResult(event: Record<string, unknown>, seq: number, time: number, ops: TimelinePatch[]): void {
    const data = isRecord(event.data) ? event.data : {}
    const message = isRecord(data.message) ? data.message : {}
    const callId = asString(message.toolCallId) || asString(data.callId) || `call-${seq}`
    let item = this.byId.get(this.callToItem.get(callId) ?? '')
    if (!item) {
      item = {
        id: `tool:${callId}`,
        kind: 'tool',
        turn: asNumber(data.turn),
        step: asNumber(data.step),
        seq,
        time,
        tool: { callId, name: '工具结果', arguments: '', status: 'running' },
      }
      this.callToItem.set(callId, item.id)
    }
    const content = Array.isArray(message.content) ? message.content : []
    const error = data.error !== undefined || message.isError === true
    const preview = limitText(contentText(content), MAX_TOOL_PREVIEW)
    const images = timelineImages(content)
    const imageRefs = content.filter((b) => isRecord(b) && b.type === 'image' && isRecord(b.attachment))
      .map((b: any) => asString(b.attachment.attachmentId)).filter(Boolean)
    const tool: ToolItemDto = {
      ...(item.tool ?? { callId, name: '工具', arguments: '' }),
      callId,
      name: item.tool?.name ?? '工具',
      arguments: item.tool?.arguments ?? '',
      status: error ? 'error' : 'success',
      resultPreview: preview || (imageRefs.length ? `[${imageRefs.length} 张图片]` : ''),
      resultIsError: error,
      ...(imageRefs.length ? { images: imageRefs } : {}),
    }
    const updated: TimelineItemDto = { ...item, id: item.id, kind: 'tool', tool, ...(images.length ? { images } : {}) }
    this.update(updated, ops)
  }

  private turnEnd(event: Record<string, unknown>, ops: TimelinePatch[]): void {
    const data = isRecord(event.data) ? event.data : {}
    const turn = asNumber(data.turn)
    const reason = isRecord(data.reason) ? asString(data.reason.kind) : ''
    for (const [attemptId, attempt] of [...this.attempts]) {
      if (attempt.turn === turn) this.removeAttempt(attemptId, ops)
    }
    for (const item of [...this.items]) {
      if (item.kind !== 'tool' || item.turn !== turn || !item.tool || item.tool.status !== 'running') continue
      const status: ToolItemDto['status'] = reason === 'completed' ? 'success' : reason === 'error' ? 'error' : 'cancelled'
      this.update({ ...item, tool: { ...item.tool, status } }, ops)
    }
    if (reason === 'error' || reason === 'aborted' || reason === 'interrupted' || reason === 'blocked') {
      const error = isRecord(data.reason) && isRecord(data.reason.error) ? asString(data.reason.error.message) : ''
      const cancelled = reason === 'aborted' || reason === 'interrupted'
      const notice: TimelineItemDto = {
        id: `notice:${asNumber(event.seq)}`,
        kind: 'notice',
        turn,
        seq: asNumber(event.seq),
        time: asNumber(event.time),
        status: cancelled ? 'cancelled' : 'error',
        title: cancelled ? '本轮已停止' : reason === 'blocked' ? '本轮被阻止' : '本轮生成失败',
        text: error || (cancelled ? '生成已停止，可以补充要求后继续。' : '模型没有完成这一轮，可以稍后重试。'),
      }
      this.upsert(notice, ops)
    }
  }
}

/** Preserve durable image references from desktop-uploaded or tool-returned content parts. */
export function timelineImages(content: unknown[]): TimelineImageDto[] {
  const images: TimelineImageDto[] = []
  for (const block of content) {
    if (!isRecord(block) || block.type !== 'image' || !isRecord(block.attachment)) continue
    const a = block.attachment
    const attachmentId = asString(a.attachmentId)
    const mediaType = asString(a.mediaType)
    const bytes = asNumber(a.bytes, 0)
    const width = asNumber(a.width, 0)
    const height = asNumber(a.height, 0)
    if (!attachmentId || !/^[A-Za-z0-9._:-]{1,200}$/.test(attachmentId) || !/^image\/[a-z0-9.+-]+$/i.test(mediaType) || bytes <= 0 || width <= 0 || height <= 0) continue
    const original = isRecord(a.originalDimensions) ? a.originalDimensions : undefined
    const originalDimensions = original && asNumber(original.width, 0) > 0 && asNumber(original.height, 0) > 0 ? { width: asNumber(original.width), height: asNumber(original.height) } : undefined
    images.push({ attachmentId, mediaType, bytes, width, height, ...(asString(a.name) ? { name: asString(a.name) } : {}), ...(originalDimensions ? { originalDimensions } : {}) })
  }
  return images
}

function contentText(content: unknown[]): string {
  const parts: string[] = []
  for (const block of content) {
    if (!isRecord(block)) continue
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block.type === 'reasoning' && typeof block.text === 'string') parts.push(block.text)
    else if (block.type === 'image') parts.push('[图片]')
    else if (block.type === 'file') {
      const name = isRecord(block.attachment) ? asString(block.attachment.name) : ''
      parts.push(name ? `[文件：${name}]` : '[文件]')
    }
  }
  return parts.join('\n')
}

function formatQuestionReply(content: unknown[]): string {
  const raw = contentText(content)
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed) || parsed.kind !== 'answer_to_pending_question') return ''
    const questions = Array.isArray(parsed.questions) ? parsed.questions : []
    const answers = Array.isArray(parsed.answers) ? parsed.answers : []
    return answers.map((a) => {
      if (!isRecord(a)) return ''
      const question = questions.find((q) => isRecord(q) && q.id === a.id)
      const title = isRecord(question) ? asString(question.question, asString(a.id)) : asString(a.id)
      const selected = Array.isArray(a.selected) ? a.selected.filter((x): x is string => typeof x === 'string') : []
      const custom = asString(a.custom).trim()
      const answer = [...selected, ...(custom ? [custom] : [])].join('、') || '（跳过）'
      return `${title}\n${answer}`
    }).filter(Boolean).join('\n\n')
  } catch { return '' }
}

function limitText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n…（内容已截断）` : text
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value
  try { return JSON.stringify(value ?? null) } catch { return String(value ?? '') }
}

/** Server-side SSE connection that follows one DSH session. */
export interface TimelineHistoryPageDto {
  items: TimelineItemDto[]
  hasMore: boolean
  oldestSeq?: number
}

/** Project one older raw controller page into the same stable items the live timeline uses. */
export function normalizeHistoryPage(raw: unknown): TimelineHistoryPageDto {
  const records = isRecord(raw) && Array.isArray(raw.records) ? raw.records : []
  const reducer = new TimelineReducer()
  reducer.loadSnapshot(records)
  const oldestSeq = oldestEventSeq(records)
  return {
    items: reducer.items.map((x) => ({ ...x })),
    hasMore: isRecord(raw) && raw.hasMore === true,
    ...(oldestSeq !== undefined ? { oldestSeq } : {}),
  }
}

export class TimelineEngine {
  constructor(private readonly dsh: DshAdapter, private readonly interactions: InteractionBridge) {}

  async stream(server: MobileWebServer, req: IncomingMessage, res: ServerResponse, sessionId: string): Promise<void> {
    const controller = this.dsh.service('sessionController')
    if (!controller) throw new Error('sessionController unavailable')
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-store, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'none'")
    res.flushHeaders?.()
    const abort = new AbortController()
    let closed = false
    const send = (frame: StreamFrame) => {
      if (closed || res.writableEnded) return
      res.write(`event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`)
    }
    const onClose = () => { closed = true; abort.abort() }
    req.on('close', onClose)
    res.on('close', onClose)
    res.on('error', onClose)

    const reducer = new TimelineReducer()
    let revision = 0
    let cursor = 0
    let title = '新会话'
    let projections: Record<string, unknown> = {}
    let passive: { active: boolean; running: boolean; queue: unknown[] | null; pendingInput: string[] } = { active: false, running: false, queue: null, pendingInput: [] }
    let ready = false
    let buffered: FollowFrameLike[] = []
    let stateTimer: NodeJS.Timeout | undefined
    let projectTimer: NodeJS.Timeout | undefined
    const unwatch = this.interactions.watch(sessionId)

    const stateDto = (): TimelineStateDto => {
      const pendingLive = this.interactions.pendingFor(sessionId)
      const pendingProjection = projectionPending(projections).filter((p) => !pendingLive.some((live) => live.id === p.id))
      return buildState(projections, passive, [...pendingProjection, ...pendingLive])
    }

    const emitPatch = (ops: TimelinePatch[]) => {
      if (!ops.length) return
      revision += 1
      send({ type: 'patch', revision, ops })
    }

    const refreshPassive = async () => {
      if (closed) return
      try {
        const s = await this.dsh.sessionState(sessionId)
        passive = { active: s.active, running: s.running, queue: s.queue ?? [], pendingInput: s.pendingInput }
        if (ready) send({ type: 'state', revision, state: stateDto() })
      } catch { /* transient while session closing */ }
    }
    const refreshProjections = async () => {
      if (closed) return
      try {
        const p = await this.dsh.projections(sessionId)
        if (p && isRecord(p) && isRecord(p.values)) {
          projections = { ...projections, ...p.values }
          if (typeof p.values.title === 'string' && p.values.title.trim()) title = p.values.title.trim()
          if (ready) send({ type: 'state', revision, state: stateDto() })
        }
      } catch { /* optional projection refresh */ }
    }
    const scheduleRefresh = () => {
      if (stateTimer) clearTimeout(stateTimer)
      stateTimer = setTimeout(() => { stateTimer = undefined; void refreshPassive() }, 40)
      if (projectTimer) clearTimeout(projectTimer)
      projectTimer = setTimeout(() => { projectTimer = undefined; void refreshProjections() }, 120)
    }
    const onInteraction = (sid: string) => {
      if (sid === sessionId && ready) send({ type: 'state', revision, state: stateDto() })
    }
    this.interactions.on('change', onInteraction)

    const heartbeat = setInterval(() => send({ type: 'heartbeat', at: Date.now() }), 12_000)

    const consume = (frame: FollowFrameLike) => {
      if (frame.type === 'event' && isRecord(frame.event)) {
        cursor = Math.max(cursor, asNumber(frame.event.seq, cursor))
        emitPatch(reducer.handleEvent(frame.event).ops)
        return true
      }
      if (frame.type === 'assistant-stream' && isRecord(frame.frame)) {
        emitPatch(reducer.handleStreamFrame(frame.frame).ops)
        return false
      }
      return false
    }

    try {
      await Promise.all([refreshPassive(), refreshProjections()])
      let first: FollowFrameLike | undefined
      const stream = controller.follow({ address: { kind: 'session', sessionId }, activate: true, assistantStream: true }, abort.signal)[Symbol.asyncIterator]()
      // Wait for the opening snapshot. The server always emits snapshot before patches.
      while (!closed) {
        const next = await stream.next()
        if (next.done) break
        const frame = next.value as FollowFrameLike
        if (frame.type === 'snapshot') { first = frame; break }
        buffered.push(frame)
        if (buffered.length > 8) break
      }
      if (!first) throw new Error('会话没有返回初始快照')
      const snap = first
      const header = isRecord(snap.header) ? snap.header : {}
      const snapProjections = isRecord(snap.projections) ? snap.projections : undefined
      const snapValues = snapProjections && isRecord(snapProjections.values) ? snapProjections.values : undefined
      title = asString(snapValues ? stripTitle(snapValues) : '') || title
      if (snapValues) projections = { ...projections, ...snapValues }
      cursor = asNumber(snap.cursor)
      const records = Array.isArray(snap.records) ? snap.records : []
      reducer.loadSnapshot(records)
      const oldestSeq = oldestEventSeq(records)
      const streamBaseline = isRecord(snap.assistantStream) ? snap.assistantStream : undefined
      const artifacts: ArtifactRefDto[] = []
      ready = true
      revision = 1
      const snapshot: TimelineSnapshotDto = {
        sessionId,
        title: title || asString(header.agentPreset) || '新会话',
        revision,
        cursor,
        hasMore: snap.hasMore === true,
        ...(oldestSeq !== undefined ? { oldestSeq } : {}),
        items: reducer.items.map((x) => ({ ...x })),
        state: stateDto(),
        artifacts,
      }
      send({ type: 'snapshot', data: snapshot })
      if (streamBaseline?.activeAttempt) emitPatch(reducer.restoreActiveAttempt(streamBaseline.activeAttempt).ops)
      for (const frame of buffered) { consume(frame); scheduleRefresh() }
      buffered = []

      while (!closed) {
        const next = await stream.next()
        if (next.done) break
        const changed = consume(next.value as FollowFrameLike)
        if (changed) scheduleRefresh()
      }
      if (!closed) send({ type: 'error', error: { code: 'unavailable', message: '会话事件流已断开，正在重新连接' } })
    } catch (error) {
      if (!closed && !abort.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error)
        send({ type: 'error', error: { code: 'unavailable', message: message || '无法读取会话事件流' } })
      }
    } finally {
      closed = true
      abort.abort()
      clearInterval(heartbeat)
      if (stateTimer) clearTimeout(stateTimer)
      if (projectTimer) clearTimeout(projectTimer)
      this.interactions.off('change', onInteraction)
      unwatch()
      req.off('close', onClose)
      res.off('close', onClose)
      res.off('error', onClose)
      if (!res.writableEnded) res.end()
    }
  }
}

function stripTitle(values: Record<string, unknown>): string {
  return typeof values.title === 'string' ? values.title : ''
}

function normalizeModel(value: unknown): ModelSelectionDto | undefined {
  if (!isRecord(value) || typeof value.provider !== 'string' || typeof value.model !== 'string') return undefined
  return { provider: value.provider, model: value.model, ...(typeof value.reasoningEffort === 'string' ? { reasoningEffort: value.reasoningEffort } : {}) }
}

function queueItems(passiveQueue: unknown, projections: Record<string, unknown>): QueueItemDto[] {
  const inbox = isRecord(projections.inbox) ? projections.inbox : undefined
  const raw: unknown[] = Array.isArray(passiveQueue) && passiveQueue.length ? passiveQueue : [
    ...(Array.isArray(inbox?.['next-step']) ? inbox['next-step'] : []),
    ...(Array.isArray(inbox?.['next-turn']) ? inbox['next-turn'] : []),
  ]
  const out: QueueItemDto[] = []
  for (const q of raw) {
    if (!isRecord(q)) continue
    const id = asString(q.id)
    if (!id) continue
    const content = Array.isArray(q.content) ? q.content : []
    const text = content.map((b) => isRecord(b) && b.type === 'text' ? asString(b.text) : '').filter(Boolean).join('\n') || '[附件]'
    const placement = asString(q.placement, asString(q.queue, 'queued'))
    if (placement === 'context') continue
    out.push({ id, placement, text, ...(typeof q.rpcId === 'string' ? { rpcId: q.rpcId } : {}) })
  }
  return out
}

function projectionPending(values: Record<string, unknown>): PendingInteractionDto[] {
  const uq = isRecord(values.userQuestions) ? values.userQuestions : undefined
  const active = Array.isArray(uq?.active) ? uq.active : []
  return active.filter(isRecord).map((entry) => {
    const id = asString(entry.callId)
    const qs = (Array.isArray(entry.questions) ? entry.questions : []).filter(isRecord)
    const first = qs[0]
    const intent = first && isRecord(first.intent) ? asString(first.intent.kind) : 'question'
    return {
      id,
      kind: intent === 'approval' ? 'approval' : intent === 'plan-review' ? 'plan-review' : 'question',
      sessionId: undefined,
      title: first ? asString(first.question, '需要你的确认') : '需要你的确认',
      questions: qs.map((q) => ({
        id: asString(q.id),
        header: asString(q.header) || undefined,
        question: asString(q.question, '请回答'),
        detail: asString(q.detail) || undefined,
        multiSelect: q.multiSelect === true,
        options: Array.isArray(q.options) ? q.options.filter(isRecord).map((o) => ({ label: asString(o.label), description: asString(o.description) || undefined })) : undefined,
      })),
      current: 0,
    } satisfies PendingInteractionDto
  }).filter((p) => p.id)
}

export function buildState(values: Record<string, unknown>, passive: { active: boolean; running: boolean }, pending: PendingInteractionDto[]): TimelineStateDto {
  const tokenUsage = isRecord(values.tokenUsage) ? values.tokenUsage : {}
  const stats = isRecord(tokenUsage.totals) ? tokenUsage.totals : tokenUsage
  const pressure = isRecord(values.contextPressure) ? values.contextPressure : {}
  const breakdown = isRecord(values.contextBreakdown) ? values.contextBreakdown : {}
  const usage: UsageDto = {
    inputTokens: asNumber(stats.uncachedInputTokens ?? stats.inputTokens),
    outputTokens: asNumber(stats.outputTokens),
    cacheReadTokens: asNumber(stats.cacheReadTokens),
    contextTokens: asNumber(pressure.surfaceTokens ?? pressure.tokens ?? pressure.usedTokens ?? pressure.pressureTokens)
      || asNumber(breakdown.surfaceTokens)
      || (asNumber(breakdown.systemTokens) + asNumber(breakdown.toolsTokens) + asNumber(breakdown.messageTokens)),
    contextWindow: asNumber(pressure.contextWindow ?? pressure.window ?? pressure.capacity),
  }
  if (usage.contextTokens && usage.contextWindow) usage.percent = Math.min(100, Math.round((usage.contextTokens / usage.contextWindow) * 100))
  const todosRaw = Array.isArray(values.todos) ? values.todos : isRecord(values.todos) && Array.isArray(values.todos.items) ? values.todos.items : []
  const legacyTodos = todosRaw.filter(isRecord).map((t, i) => ({ id: asString(t.id, String(i)), content: asString(t.content, asString(t.title, '')), status: asString(t.status, 'pending') })).filter((t) => t.content)
  // Experimental Timeline replaces the legacy todo tool. Its projection nests
  // recorded tasks under view.trees; expose those tasks through the same mobile
  // checklist DTO so the installed profile works without special casing the UI.
  const timelineValue = isRecord(values.timeline) ? values.timeline : {}
  const timelineView = isRecord(timelineValue.view) ? timelineValue.view : isRecord(timelineValue.val) && isRecord(timelineValue.val.view) ? timelineValue.val.view : timelineValue
  const timelineTrees = Array.isArray(timelineView.trees) ? timelineView.trees.filter(isRecord) : []
  const timelineTodos = timelineTrees.flatMap((tree, ti) => {
    const tasks = Array.isArray(tree.tasks) ? tree.tasks.filter(isRecord) : []
    return tasks.map((task, i) => {
      const rawStatus = asString(task.status, 'pending')
      const status = rawStatus === 'done' ? 'completed' : rawStatus === 'active' ? 'in_progress' : rawStatus === 'cancelled' ? 'cancelled' : 'pending'
      return { id: `${asString(tree.id, String(ti))}:${asString(task.id, String(i))}`, content: asString(task.title, asString(task.content, '')), status }
    })
  }).filter((t) => t.content)
  const todos = legacyTodos.length ? legacyTodos : timelineTodos
  const goalOuter = isRecord(values.goal) ? values.goal : undefined
  const goalRaw = goalOuter && isRecord(goalOuter.goal) ? goalOuter.goal : goalOuter && isRecord(goalOuter.current) && isRecord(goalOuter.current.goal) ? goalOuter.current.goal : goalOuter
  const goalStatus = goalRaw ? asString(goalRaw.status, asString(goalRaw.phase)) : ''
  const goal = goalRaw ? { id: asString(goalRaw.id) || undefined, text: asString(goalRaw.objective, asString(goalRaw.text)), status: goalStatus || undefined, active: goalStatus === 'active' || goalRaw.active === true } : undefined
  const planRaw = isRecord(values.plan) ? values.plan : {}
  const modelRaw = isRecord(values.modelSelection) ? values.modelSelection : {}
  const model = normalizeModel(modelRaw.next) ?? normalizeModel(modelRaw.lastUsed)
  return {
    revision: 0,
    cursor: 0,
    running: passive.running === true,
    active: passive.active === true,
    queue: queueItems(undefined, values),
    pending,
    ...(todos.length ? { todos } : {}),
    ...(usage.inputTokens || usage.outputTokens || usage.contextTokens ? { usage } : {}),
    ...(goal?.text ? { goal } : {}),
    planMode: planRaw.active === true || planRaw.pending === true,
    ...(model ? { model } : {}),
  }
}
