import { EventEmitter } from 'node:events'
import type { PendingInteractionDto, QuestionDto } from '../contracts/protocol.ts'
import { asString, isRecord, randomId } from './util.ts'

type AnswerBatch = { id: string; selected: string[]; custom?: string }[]

interface PendingMirror {
  id: string
  sessionId: string
  dto: PendingInteractionDto
  kind: 'questions' | 'approval'
  resolve: (value: any) => void
  settled: boolean
  disposeSignal?: () => void
}

/**
 * Mirrors live human-interaction requests to paired phones without taking the
 * request away from the official desktop client. We prepend a waterfall
 * listener and race our mobile answer against next(): whichever human answers
 * first settles the request; the other surface converges via projections/log.
 */
export class InteractionBridge extends EventEmitter {
  private readonly pending = new Map<string, PendingMirror>()
  private readonly watchers = new Map<string, number>()
  private installed = false

  install(ctx: { on?: (name: string, listener: (...args: any[]) => any, options?: boolean | Record<string, unknown>) => unknown }): void {
    if (this.installed || typeof ctx.on !== 'function') return
    this.installed = true
    try {
      ctx.on('user-questions/request', (request: unknown, next: () => unknown) => this.intercept(request, next), true)
    } catch {
      // Optional capability: hosts without the event simply use projection.follow.
    }
    try {
      ctx.on('approval/request', (request: unknown, next: () => unknown) => this.interceptApproval(request, next), true)
    } catch {
      // Approval events are optional on minimal hosts.
    }
  }

  /** Count an active mobile viewer for a session; without viewers we stay transparent. */
  watch(sessionId: string): () => void {
    this.watchers.set(sessionId, (this.watchers.get(sessionId) ?? 0) + 1)
    let disposed = false
    return () => {
      if (disposed) return
      disposed = true
      const left = (this.watchers.get(sessionId) ?? 1) - 1
      if (left <= 0) this.watchers.delete(sessionId)
      else this.watchers.set(sessionId, left)
    }
  }

  private intercept(request: unknown, next: () => unknown): unknown {
    const downstream = Promise.resolve().then(() => next())
    // Avoid unhandled rejection when a mobile answer wins the race before the
    // official answerer settles.
    downstream.catch(() => undefined)
    if (!isRecord(request) || !Array.isArray(request.questions)) return downstream
    const agent = isRecord(request.agent) ? request.agent : undefined
    const sessionId = agent ? asString(agent.id) : ''
    if (!sessionId || !(this.watchers.get(sessionId)! > 0)) return downstream
    const questions = request.questions.filter(isRecord)
    if (!questions.length) return downstream
    const firstIntent = questions.map((q) => q.intent).find(isRecord) as Record<string, unknown> | undefined
    const explicitCallId = isRecord(request.wait) ? asString(request.wait.callId) : ''
    const intentCallId = asString(firstIntent?.callId)
    const id = explicitCallId || intentCallId || randomId(12)
    if (this.pending.has(id)) return downstream

    const dto = toPendingDto(id, sessionId, questions)
    const deferred = Promise.withResolvers<{ answers: AnswerBatch }>()
    const mirror: PendingMirror = { id, sessionId, dto, kind: 'questions', resolve: deferred.resolve, settled: false }
    const signal = request.signal
    if (signal instanceof AbortSignal) {
      const abort = () => this.drop(id)
      if (signal.aborted) return downstream
      signal.addEventListener('abort', abort, { once: true })
      mirror.disposeSignal = () => signal.removeEventListener('abort', abort)
    }
    this.pending.set(id, mirror)
    this.notify(sessionId)

    const mobile = deferred.promise
    return Promise.race([mobile, downstream]).finally(() => {
      if (!mirror.settled) this.drop(id)
    })
  }

  /** Mirror the native one-shot approval waterfall; tools never receive arguments here. */
  private interceptApproval(request: unknown, next: () => unknown): unknown {
    const downstream = Promise.resolve().then(() => next())
    downstream.catch(() => undefined)
    if (!isRecord(request)) return downstream
    const agent = isRecord(request.agent) ? request.agent : undefined
    const sessionId = agent ? asString(agent.id) : ''
    if (!sessionId || !(this.watchers.get(sessionId)! > 0)) return downstream
    const rawCallId = asString(request.callId)
    const id = `approval:${rawCallId || randomId(12)}`
    if (this.pending.has(id)) return downstream
    const dto = toApprovalDto(id, sessionId, request)
    const deferred = Promise.withResolvers<'allowed-once' | 'rejected'>()
    const mirror: PendingMirror = { id, sessionId, dto, kind: 'approval', resolve: deferred.resolve, settled: false }
    const signal = request.signal
    if (signal instanceof AbortSignal) {
      if (signal.aborted) return downstream
      const abort = () => this.drop(id)
      signal.addEventListener('abort', abort, { once: true })
      mirror.disposeSignal = () => signal.removeEventListener('abort', abort)
    }
    this.pending.set(id, mirror)
    this.notify(sessionId)
    return Promise.race([deferred.promise, downstream]).finally(() => {
      if (!mirror.settled) this.drop(id)
    })
  }

  pendingFor(sessionId: string): PendingInteractionDto[] {
    return [...this.pending.values()].filter((p) => p.sessionId === sessionId).map((p) => p.dto)
  }

  allPending(): PendingInteractionDto[] {
    return [...this.pending.values()].map((p) => p.dto)
  }

  respond(sessionId: string, interactionId: string, answers: AnswerBatch): boolean {
    const mirror = this.pending.get(interactionId)
    if (!mirror || mirror.sessionId !== sessionId || mirror.settled) return false
    // Validate exact question coverage before settling the live promise.
    const expected = mirror.dto.questions ?? []
    const answered = new Map(answers.map((a) => [a.id, a]))
    if (answered.size !== answers.length || answers.length !== expected.length) return false
    for (const q of expected) if (!answered.has(q.id)) return false
    if (mirror.kind === 'approval') {
      const q = expected[0]!
      const selected = answered.get(q.id)?.selected ?? []
      if (selected.length !== 1) return false
      const choice = selected[0]
      const outcome = choice === q.approveValue || choice === q.approveLabel || choice === 'allowed-once'
        ? 'allowed-once'
        : choice === q.rejectValue || choice === q.rejectLabel || choice === 'rejected' ? 'rejected' : undefined
      if (!outcome) return false
      mirror.settled = true
      this.pending.delete(interactionId)
      mirror.disposeSignal?.()
      mirror.resolve(outcome)
      this.notify(sessionId)
      return true
    }
    mirror.settled = true
    this.pending.delete(interactionId)
    mirror.disposeSignal?.()
    mirror.resolve({ answers })
    this.notify(sessionId)
    return true
  }

  /** A live request settled elsewhere (desktop or timeout); remove our mirror. */
  private drop(id: string): void {
    const mirror = this.pending.get(id)
    if (!mirror) return
    mirror.settled = true
    this.pending.delete(id)
    mirror.disposeSignal?.()
    this.notify(mirror.sessionId)
  }

  private notify(sessionId: string): void {
    this.emit('change', sessionId)
  }
}

function toApprovalDto(id: string, sessionId: string, request: Record<string, unknown>): PendingInteractionDto {
  const toolName = asString(request.toolName, 'tool')
  const display = isRecord(request.displayReason) ? request.displayReason : undefined
  const localized = display ? asString(display.zh) || asString(display['zh-CN']) || asString(display.en) || undefined : undefined
  const reason = asString(request.reason)
  const question = localized || reason || `智能体想使用 ${toolName} 执行一项需要授权的操作`
  const detail = `工具：${toolName}${reason && reason !== question ? `\n\n${reason}` : ''}`
  const approveLabel = '允许一次'
  const rejectLabel = '拒绝'
  return {
    id, sessionId, kind: 'approval', title: question, approveLabel, rejectLabel, detail,
    questions: [{
      id: asString(request.callId) || 'approval', header: toolName, question, detail, intent: 'approval',
      approveLabel, rejectLabel, approveValue: 'allowed-once', rejectValue: 'rejected',
    }],
  }
}

function toPendingDto(id: string, sessionId: string, questions: Record<string, unknown>[]): PendingInteractionDto {
  const mapped: QuestionDto[] = questions.map((q) => {
    const intent = isRecord(q.intent) ? q.intent : undefined
    const display = intent && isRecord(intent.display) ? intent.display as Record<string, unknown> : undefined
    const localized = (value: unknown): string | undefined => {
      if (typeof value === 'string') return value
      if (!isRecord(value)) return undefined
      return asString(value.zh) || asString(value['zh-CN']) || asString(value.en) || undefined
    }
    const intentKind = intent?.kind === 'plan-review' ? 'plan-review' : intent?.kind === 'approval' ? 'approval' : 'question'
    const questionText = localized(display?.question) || asString(q.question, '需要你的确认')
    return {
      id: asString(q.id, randomId(4)),
      header: asString(q.header) || undefined,
      question: questionText,
      detail: localized(q.detail) || undefined,
      multiSelect: q.multiSelect === true,
      options: Array.isArray(q.options)
        ? q.options.filter(isRecord).map((o) => ({
            label: asString(o.label),
            description: asString(o.description) || undefined,
            ...(isRecord(o) && o.recommended === true ? { recommended: true } : {}),
          })).filter((o) => o.label)
        : undefined,
      intent: intentKind,
      ...(intentKind === 'approval'
        ? {
            approveLabel: localized(display?.approve) || '允许',
            rejectLabel: localized(display?.reject) || '拒绝',
            approveValue: asString(intent?.approve) || undefined,
            rejectValue: asString(intent?.reject) || undefined,
          }
        : {}),
      ...(intentKind === 'plan-review' ? { approveValue: asString(intent?.approve) || undefined } : {}),
    }
  })
  const first = mapped[0]
  const kind = first?.intent === 'approval' ? 'approval' : first?.intent === 'plan-review' ? 'plan-review' : 'question'
  return {
    id,
    kind,
    sessionId,
    title: first?.question ?? '需要你的确认',
    questions: mapped,
    ...(first?.detail ? { detail: first.detail } : {}),
    ...(first?.approveLabel ? { approveLabel: first.approveLabel } : {}),
    ...(first?.rejectLabel ? { rejectLabel: first.rejectLabel } : {}),
  }
}
