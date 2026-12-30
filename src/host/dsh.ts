import type {
  ArtifactRefDto,
  ModelCatalogDto,
  ModelSelectionDto,
  SessionPendingInteraction,
  SessionSummaryDto,
  TimelineImageDto,
  VoiceStatusDto,
  VoiceTranscriptionDto,
} from './types-internal.ts'
import { basename, posix, relative as relativePath, resolve as resolvePath, sep } from 'node:path'
import {
  OPTIMIZER_MAX_INPUT_CHARS, OPTIMIZER_SYSTEM_PROMPT, OPTIMIZER_TIMEOUT_MS,
  renderOptimizerUserPrompt, resolveOptimizerRoute, unwrapOptimizerFence,
  type OptimizerRoute, type PromptOptimizationResult,
} from './prompt-optimizer.ts'
import { asNumber, asString, isRecord, randomToken } from './util.ts'
import { DirectoryBrowseError, listComputerDirectories, type DirectoryListing } from './directory-browse.ts'

export class DshError extends Error {
  constructor(readonly code: string, readonly status = 500, message = code) {
    super(message)
  }
}

export type ServiceBag = {
  get(name: string): any
}

export interface FollowFrameLike {
  type?: string
  [key: string]: unknown
}

const enc = new TextEncoder()

/** Thin, capability-probed facade over Host services; DSH 0.2.x and 0.3.x compatible. */
/** Local job registry reports a non-zero process exit as `completed` plus exitCode; surface it as failed for mobile. */
export function normalizedJobStatus(status: string, exitCode?: number): string {
  if (status === 'completed' && typeof exitCode === 'number' && exitCode !== 0) return 'failed'
  return status
}

/** Normalize a workspace-tree path to forward slashes and refuse absolute/traversing input. */
export function normalizeWorkspaceRelativePath(input: string): string {
  const raw = String(input ?? '').replace(/\\/g, '/')
  if (!raw || raw.includes('\0') || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) throw new DshError('bad-request', 400, '工作区文件路径无效')
  const normalized = posix.normalize(raw).replace(/\/+$/, '')
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) throw new DshError('bad-request', 400, '工作区文件路径越界或为空')
  return normalized
}

function isWithinRoot(root: string, candidate: string): boolean {
  const a = process.platform === 'win32' ? root.toLowerCase() : root
  const b = process.platform === 'win32' ? candidate.toLowerCase() : candidate
  return b === a || b.startsWith(a.endsWith(sep) ? a : a + sep)
}

export class DshAdapter {
  private readonly ctx: ServiceBag

  constructor(ctx: { get(name: string): unknown }) {
    this.ctx = ctx as unknown as ServiceBag
  }

  service(name: string): any | undefined {
    try {
      const value = this.ctx.get(name)
      return value ?? undefined
    } catch {
      return undefined
    }
  }

  has(name: string): boolean {
    return this.service(name) !== undefined
  }

  capabilities(): Record<string, boolean> {
    const names = [
    'sessionController', 'modelController', 'workspaceRegistry', 'workspaceController', 'workspaceFiles',
      'workspaceChanges', 'userQuestions', 'fileUploads', 'fileReferences', 'commands',
    'goals', 'planMode', 'jobs', 'jobController', 'subagents', 'sessionStatus',
    'officeKit', 'attachments', 'agents', 'skills', 'sessionSkillCatalog',
    'speechController', 'speechToText',
    ]
    return Object.fromEntries(names.map((name) => [name, this.has(name)]))
  }

  private require(name: string): any {
    const value = this.service(name)
    if (!value) throw new DshError('unavailable', 503, `当前 DSH 没有提供 ${name} 服务`)
    return value
  }

  private mapError(error: unknown): never {
    if (error instanceof DshError) throw error
    const value = isRecord(error) ? error : {}
    const code = asString(value.code, '')
    const message = error instanceof Error ? error.message : asString(value.message, '操作失败')
    if (code.includes('not-found')) throw new DshError('session/not-found', 404, '会话不存在或已删除')
    if (code.includes('unauthorized') || code.includes('forbidden')) throw new DshError('forbidden', 403, message)
    if (code.includes('cancelled') || code.includes('aborted')) throw new DshError('cancelled', 409, '操作已取消')
    if (code.includes('bad-request') || code.includes('invalid')) throw new DshError('bad-request', 400, message)
    if (code.includes('unavailable')) throw new DshError('unavailable', 503, message)
    throw error instanceof Error ? error : new DshError('internal', 500, message)
  }

  private async call<T>(fn: () => Promise<T> | T): Promise<T> {
    try {
      return await fn()
    } catch (error) {
      this.mapError(error)
    }
  }

  async listSessions(): Promise<SessionSummaryDto[]> {
    const controller = this.require('sessionController')
    const value = await this.call(() => controller.list({}, AbortSignal.timeout(30_000)))
    const items: unknown[] = Array.isArray(value?.items) ? value.items : []
    const workspaces = await this.listWorkspaces().catch(() => [])
    const workspaceBySession = new Map<string, { id: string; name: string }>()
    for (const w of workspaces) for (const sid of w.sessionIds ?? []) workspaceBySession.set(sid, { id: w.id, name: w.name })
    return items.filter(isRecord).map((s) => {
      const id = String(s.sessionId ?? s.id ?? '')
      const projections = isRecord(s.projections) ? s.projections : {}
      const values = isRecord(projections.values) ? projections.values : {}
      const title = firstNonEmpty(values.title, values.sessionTitle, values['session.title'], values.name) || '新会话'
      const ws = workspaceBySession.get(id)
      const running = s.running === true
      return {
        id,
        title: title.slice(0, 300),
        updatedAt: asNumber(s.updatedAt, 0),
        cwd: typeof s.cwd === 'string' ? s.cwd : undefined,
        workspaceId: ws?.id,
        workspaceName: ws?.name,
        running,
        pending: [],
        phase: running ? 'running' : 'idle',
        unread: typeof values.unread === 'boolean' ? values.unread : undefined,
        blank: s.blank === true,
        parentSessionId: typeof s.parentSessionId === 'string' ? s.parentSessionId : undefined,
        origin: typeof s.origin === 'string' ? s.origin : undefined,
        agentAvailable: s.agentAvailable === true,
      } satisfies SessionSummaryDto
    }).filter((s) => s.id)
  }

  private workspaceView(raw: unknown): { id: string; name: string; path?: string; sessionIds?: string[]; pinned?: boolean; order?: number } {
    const w = isRecord(raw) ? raw : {}
    return {
      id: String(w.id ?? w.workspaceId ?? ''),
      name: firstNonEmpty(w.name, w.title) || '工作区',
      path: typeof w.path === 'string' ? w.path : typeof w.cwd === 'string' ? w.cwd : undefined,
      sessionIds: Array.isArray(w.sessionIds) ? w.sessionIds.filter((x: unknown): x is string => typeof x === 'string') : [],
      pinned: w.pinned === true,
      order: typeof w.order === 'number' ? w.order : undefined,
    }
  }

  async listWorkspaces(): Promise<{ id: string; name: string; path?: string; sessionIds?: string[]; pinned?: boolean; order?: number }[]> {
    const registry = this.require('workspaceRegistry')
    const raw = await this.call(() => Promise.resolve(registry.list()))
    if (!Array.isArray(raw)) return []
    return raw.filter(isRecord).map((w) => this.workspaceView(w)).filter((w) => w.id)
  }

  /** List folders on the computer itself for the phone's remote workspace chooser. */
  async browseDirectories(path?: string | null): Promise<DirectoryListing> {
    try { return await listComputerDirectories(path) }
    catch (error) {
      if (error instanceof DirectoryBrowseError) throw new DshError(error.status === 404 ? 'not-found' : error.status === 403 ? 'forbidden' : 'bad-request', error.status, error.message)
      throw error
    }
  }

  /** Register an existing absolute directory as a Workspace (idempotent in DSH). */
  async createWorkspace(path: string): Promise<{ workspace: ReturnType<DshAdapter['workspaceView']>; created: boolean }> {
    if (typeof path !== 'string' || !path.trim() || path.length > 32768 || /[\0\r\n]/.test(path)) throw new DshError('bad-request', 400, '请输入电脑上的完整目录路径')
    const controller = this.require('workspaceController')
    let raw: any
    try { raw = await this.call(() => controller.create({ path })) }
    catch (error) {
      if (error instanceof DshError && error.status === 400) throw new DshError('bad-request', 400, '无法登记这个目录为工作区，请确认它在电脑上存在且可以访问')
      throw error
    }
    const workspace = this.workspaceView(raw?.workspace)
    if (!workspace.id) throw new DshError('internal', 502, '宿主没有返回新建的工作区')
    return { workspace, created: raw?.created === true }
  }

  async renameWorkspace(workspaceId: string, title: string): Promise<ReturnType<DshAdapter['workspaceView']>> {
    const name = String(title ?? '').trim()
    if (!workspaceId) throw new DshError('bad-request', 400, '缺少工作区标识')
    if (!name) throw new DshError('bad-request', 400, '工作区名称不能为空')
    if (name.length > 120) throw new DshError('bad-request', 400, '工作区名称不能超过 120 个字')
    const controller = this.require('workspaceController')
    try {
      const raw = await controller.rename({ workspaceId, title: name })
      return this.workspaceView(raw?.workspace)
    } catch (error) {
      if (/name-conflict|already in use/i.test(asString(isRecord(error) ? error.code : '') + ' ' + (error instanceof Error ? error.message : ''))) throw new DshError('bad-request', 409, `已有同名工作区「${name}」，请换一个名称`)
      return this.call(() => { throw error })
    }
  }

  async deleteWorkspace(workspaceId: string): Promise<{ deleted: boolean }> {
    if (!workspaceId) throw new DshError('bad-request', 400, '缺少工作区标识')
    const controller = this.require('workspaceController')
    await this.call(() => controller.delete({ workspaceId }))
    return { deleted: true }
  }

  async sessionState(sessionId: string): Promise<{ active: boolean; running: boolean; cursor: number; queue: unknown[]; pendingInput: string[] }> {
    const controller = this.require('sessionController')
    const state = await this.call(() => controller.state({ sessionId }, AbortSignal.timeout(10_000)))
    return {
      active: state?.active === true,
      running: state?.running === true,
      cursor: asNumber(state?.cursor),
      queue: Array.isArray(state?.queue) ? state.queue : [],
      pendingInput: Array.isArray(state?.pendingInput) ? state.pendingInput.filter((x: unknown): x is string => typeof x === 'string') : [],
    }
  }

  async projections(sessionId: string): Promise<{ kind?: string; values: Record<string, unknown>; asOfSeq?: number } | null> {
    const controller = this.require('sessionController')
    const raw = await this.call(() => controller.projections({ sessionId }, AbortSignal.timeout(10_000)))
    if (!isRecord(raw) || !isRecord(raw.values)) return null
    return { ...(typeof raw.kind === 'string' ? { kind: raw.kind } : {}), values: raw.values, ...(typeof raw.asOfSeq === 'number' ? { asOfSeq: raw.asOfSeq } : {}) }
  }

  async modelCatalog(): Promise<ModelCatalogDto> {
    // DSH 0.3 moved the catalog to modelController.catalog(). DSH 0.2.x
    // exposes the same response through sessionController.modelCatalog().
    const mc = this.service('modelController')
    const raw = mc && typeof mc.catalog === 'function'
      ? await this.call(() => mc.catalog())
      : await this.call(() => {
          const sc = this.require('sessionController')
          if (typeof sc.modelCatalog !== 'function') throw new DshError('unavailable', 503, '当前 DSH 没有提供模型目录服务')
          return sc.modelCatalog()
        })
    const groups = Array.isArray(raw?.groups) ? raw.groups : []
    return {
      default: normalizeSelection(raw?.default),
      groups: groups.filter(isRecord).map((g: Record<string, any>) => ({
        id: String(g.id ?? g.name ?? ''),
        name: String(g.name ?? g.id ?? ''),
        models: (Array.isArray(g.models) ? g.models : []).filter(isRecord).map((m: Record<string, any>) => ({
          provider: String(g.id ?? ''),
          providerName: String(g.name ?? g.id ?? ''),
          id: String(m.id ?? ''),
          name: String(m.name ?? m.id ?? ''),
          description: typeof m.description === 'string' ? m.description : undefined,
          reasoningEfforts: Array.isArray(m.reasoning?.efforts)
            ? m.reasoning.efforts.filter(isRecord).map((e: any) => ({ id: String(e.id ?? ''), name: String(e.name ?? e.id ?? ''), description: typeof e.description === 'string' ? e.description : undefined }))
            : undefined,
          defaultEffort: typeof m.reasoning?.defaultEffort === 'string' ? m.reasoning.defaultEffort : undefined,
        })),
      })).filter((g: { id: string }) => g.id),
      failures: Array.isArray(raw?.failures) ? raw.failures.filter(isRecord).map((f: Record<string, unknown>) => ({ id: String(f.id ?? ''), name: String(f.name ?? ''), message: String(f.message ?? '') })) : [],
    }
  }

  async createSession(input: { workspaceId?: string; cwd?: string; agentPreset?: string } = {}): Promise<{ sessionId: string; agentPreset?: string }> {
    const controller = this.require('sessionController')
    const raw = await this.call(() => controller.create(input))
    return { sessionId: String(raw?.sessionId ?? raw?.id ?? ''), agentPreset: typeof raw?.agentPreset === 'string' ? raw.agentPreset : undefined }
  }

  async renameSession(sessionId: string, title: string): Promise<{ title: string; seq: number }> {
    const controller = this.require('sessionController')
    const raw = await this.call(() => controller.rename({ sessionId, title }))
    return { title: String(raw?.title ?? title), seq: asNumber(raw?.seq) }
  }

  async searchSessions(query: string): Promise<{ sessionId: string; snippet: string }[]> {
    const controller = this.require('sessionController')
    const raw = await this.call(() => controller.search({ query }, AbortSignal.timeout(20_000)))
    return (Array.isArray(raw?.items) ? raw.items : []).filter(isRecord).map((x: any) => ({ sessionId: String(x.sessionId ?? ''), snippet: String(x.snippet ?? '') }))
  }

  async forkSession(sessionId: string, atSeq?: number): Promise<string> {
    const controller = this.require('sessionController')
    const raw = await this.call(() => controller.fork(atSeq === undefined ? { sessionId } : { sessionId, atSeq }))
    return String(raw?.sessionId ?? '')
  }

  async selectModel(sessionId: string, selection: ModelSelectionDto): Promise<ModelSelectionDto> {
    const controller = this.require('sessionController')
    const raw = await this.call(() => controller.selectModel({ sessionId, ...selection }))
    return normalizeSelection(raw?.selected) ?? selection
  }

  private async optimizerRoute(sessionId: string): Promise<OptimizerRoute | undefined> {
    try {
      const p = await this.projections(sessionId)
      const route = resolveOptimizerRoute(p?.values?.modelSelection)
      if (route) return route
    } catch { /* fall back to catalog/global default */ }
    try {
      const catalog = await this.service('modelController')?.catalog?.()
      const route = resolveOptimizerRoute(undefined, catalog?.default)
      if (route) return route
    } catch { /* fall back to the global default selector */ }
    try { return resolveOptimizerRoute(undefined, undefined, this.service('agentDefaultModel')?.currentSelection?.()) } catch { return undefined }
  }

  /**
   * Side-call the conversation's currently selected model to rewrite a draft.
   * Unlike prompt(), this never enqueues anything and never touches session history.
   */
  async optimizePrompt(sessionId: string, draft: string, externalSignal?: AbortSignal): Promise<PromptOptimizationResult> {
    if (typeof draft !== 'string' || draft.trim() === '') throw new DshError('bad-request', 400, '请先输入需要优化的提示词')
    if (draft.length > OPTIMIZER_MAX_INPUT_CHARS) throw new DshError('bad-request', 400, `提示词 ${draft.length} 字，超过 ${OPTIMIZER_MAX_INPUT_CHARS} 字上限，请先精简内容`)
    const llm = this.service('llm')
    if (!llm || typeof llm.stream !== 'function') throw new DshError('unavailable', 503, '当前 DSH 未提供模型调用能力，无法优化提示词')
    const route = await this.optimizerRoute(sessionId)
    if (!route) throw new DshError('model-unavailable', 409, '当前会话没有可用模型，请先在输入框下方选择模型')
    if (externalSignal?.aborted) throw new DshError('cancelled', 409, '提示词优化已取消')

    const controller = new AbortController()
    let timedOut = false
    let userAborted = false
    const timer = setTimeout(() => { timedOut = true; controller.abort(new Error('prompt optimizer timeout')) }, OPTIMIZER_TIMEOUT_MS)
    const forward = () => { userAborted = true; controller.abort(externalSignal?.reason) }
    externalSignal?.addEventListener('abort', forward, { once: true })
    let text = ''
    let finishKind = ''
    let finishFailure = ''
    let outputTokens: number | undefined
    try {
      const request = {
        provider: route.provider,
        model: route.model,
        ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
        messages: [{ role: 'user', content: [{ type: 'text', text: renderOptimizerUserPrompt(draft) }] }],
        system: OPTIMIZER_SYSTEM_PROMPT,
        temperature: 0.7,
        signal: controller.signal,
      }
      for await (const chunk of llm.stream(request) as AsyncIterable<any>) {
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
        else if (chunk.type === 'usage') {
          const tokens = asNumber(chunk.usage?.outputTokens, -1)
          if (tokens >= 0) outputTokens = tokens
        } else if (chunk.type === 'finish') {
          const reason = isRecord(chunk.reason) ? chunk.reason : {}
          finishKind = asString(reason.kind)
          finishFailure = isRecord(reason.failure) ? asString(reason.failure.message) : ''
        }
      }
    } catch (error) {
      if (timedOut) throw new DshError('timeout', 504, '提示词优化超时，请缩短内容或稍后重试')
      if (userAborted) throw new DshError('cancelled', 409, '提示词优化已取消')
      const message = error instanceof Error ? error.message : asString(error)
      throw new DshError('model-error', 502, `模型调用失败${message ? `：${message}` : ''}`)
    } finally {
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', forward)
    }
    if (timedOut) throw new DshError('timeout', 504, '提示词优化超时，请缩短内容或稍后重试')
    if (userAborted) throw new DshError('cancelled', 409, '提示词优化已取消')
    if (finishKind === 'error' || finishKind === 'aborted') throw new DshError('model-error', 502, `模型调用失败${finishFailure ? `：${finishFailure}` : ''}`)
    if (finishKind === 'max-tokens') throw new DshError('model-error', 502, '优化结果达到模型输出长度上限，请缩短输入内容后重试')
    if (finishKind === 'tool-calls') throw new DshError('model-error', 502, '模型意外调用了工具，无法完成纯文本优化')
    const optimized = unwrapOptimizerFence(text)
    if (!optimized) throw new DshError('model-error', 502, '模型没有返回可用的优化内容，请重试')
    return { text: optimized, model: `${route.provider}/${route.model}`, ...(outputTokens !== undefined ? { outputTokens } : {}) }
  }

  async prompt(sessionId: string, content: unknown[], mode: 'queue' | 'steer' = 'queue', requestId = randomToken(12)): Promise<{ accepted: boolean; requestId: string }> {
    const controller = this.require('sessionController')
    const value = await this.call(() => controller.prompt({
      requestId,
      sessionId,
      mode,
      content,
      clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }, AbortSignal.timeout(30_000)))
    return { accepted: value?.accepted === true, requestId }
  }

  /** Stage a browser file/image through DSH's own bounded upload pipeline. */
  async uploadAttachment(sessionId: string, name: string, mediaType: string | undefined, data: AsyncIterable<Uint8Array>, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const uploads = this.require('fileUploads')
    if (mediaType && /^image\/(png|jpeg|webp|gif)$/i.test(mediaType)) {
      const value = await this.call(() => uploads.uploadImageStream({ sessionId, data, mediaType: mediaType.toLowerCase(), ...(name ? { name } : {}), ...(signal ? { signal } : {}) }))
      const image = isRecord(value?.image) ? value.image : {}
      return {
        receiptId: String(value?.receiptId ?? ''), type: 'image', name: asString(image.name, name), mediaType: asString(image.mediaType, mediaType),
        bytes: asNumber(image.bytes), width: asNumber(image.width), height: asNumber(image.height),
      }
    }
    const value = await this.call(() => uploads.uploadStream({ sessionId, data, ...(name ? { name } : {}), ...(signal ? { signal } : {}) }))
    const file = isRecord(value?.file) ? value.file : {}
    return { receiptId: String(value?.receiptId ?? ''), type: 'file', name: asString(file.name, name), mediaType: 'application/octet-stream', bytes: asNumber(file.bytes) }
  }

  promptText(sessionId: string, text: string, mode: 'queue' | 'steer' = 'queue', requestId?: string) {
    return this.prompt(sessionId, [{ type: 'text', text }], mode, requestId)
  }

  async cancel(sessionId: string): Promise<void> {
    const controller = this.require('sessionController')
    await this.call(() => controller.cancel({ sessionId }))
  }

  async updateQueue(sessionId: string, itemId: string, action: { kind: 'remove' } | { kind: 'steer' } | { kind: 'edit'; content: { type: 'text'; text: string }[] }): Promise<void> {
    const controller = this.require('sessionController')
    await this.call(() => controller.updateQueue({ sessionId, itemId, action }))
  }

  async resolveAgent(sessionId: string): Promise<any> {
    const controller = this.require('sessionController')
    const result = await this.call(() => controller.resolveAgent(sessionId))
    if (!result || result.error) throw new DshError('session/not-found', 404, '会话不可用')
    if (!result.agent) throw new DshError('session/not-available', 409, '会话当前无法操作')
    return result.agent
  }

  async answerQuestion(sessionId: string, callId: string, answers: { id: string; selected: string[]; custom?: string }[]): Promise<boolean> {
    const uq = this.require('userQuestions')
    const agent = await this.resolveAgent(sessionId)
    return Boolean(await this.call(() => uq.answer(agent, callId, { answers })))
  }

  async listCommands(sessionId: string): Promise<{ name: string; description: string; inputHint?: string; acceptsAttachments?: boolean }[]> {
    const commands = this.require('commands')
    const agent = await this.resolveAgent(sessionId)
    const raw = await this.call(() => Promise.resolve(commands.list(agent)))
    return (Array.isArray(raw) ? raw : []).filter(isRecord).map((c: any) => ({
      name: String(c.name ?? ''), description: String(c.description ?? ''), inputHint: typeof c.input?.hint === 'string' ? c.input.hint : undefined, acceptsAttachments: c.input?.attachments === true,
    })).filter((c) => c.name)
  }

  async executeCommand(sessionId: string, line: string, receiptIds: string[] = []): Promise<{ commandId?: string; result?: { kind?: string; text?: string } } | null> {
    const commands = this.require('commands')
    const agent = await this.resolveAgent(sessionId)
    const value = await this.call(() => commands.execute(agent, line, receiptIds.map((receiptId) => ({ type: 'file' as const, receiptId })), AbortSignal.timeout(120_000)))
    if (!value) return null
    return { commandId: typeof value.commandId === 'string' ? value.commandId : undefined, result: isRecord(value.result) ? { kind: typeof value.result.kind === 'string' ? value.result.kind : undefined, text: typeof value.result.text === 'string' ? value.result.text : undefined } : undefined }
  }

  async referenceCandidates(sessionId: string, query: string): Promise<unknown[]> {
    const refs = this.service('fileReferences')
    if (!refs) return []
    const agent = await this.resolveAgent(sessionId)
    const raw = typeof refs.remoteList === 'function' ? await refs.remoteList(agent, query, AbortSignal.timeout(5000)) : await refs.list(agent, query, AbortSignal.timeout(5000))
    return Array.isArray(raw) ? raw : []
  }

  async agentPresets(): Promise<{ id: string; name?: string; description?: string }[]> {
    const registry = this.service('agentPresets')
    if (!registry) return []
    const raw = await this.call(() => registry.list())
    return (Array.isArray(raw) ? raw : []).filter(isRecord).map((p: any) => ({ id: String(p.id ?? p.name ?? ''), name: typeof p.name === 'string' ? p.name : undefined, description: typeof p.description === 'string' ? p.description : undefined })).filter((p) => p.id)
  }

  async listJobs(sessionId: string): Promise<Record<string, unknown>[]> {
    const jobs = this.service('jobs')
    if (!jobs) return []
    const raw = await this.call(() => Promise.resolve(jobs.list(sessionId)))
    return (Array.isArray(raw) ? raw : []).filter(isRecord).map((j: any) => ({
      id: String(j.id ?? ''), kind: String(j.kind ?? ''), label: String(j.label ?? j.kind ?? '后台任务'), status: normalizedJobStatus(String(j.status ?? 'unknown'), typeof j.exitCode === 'number' ? j.exitCode : undefined),
      progress: typeof j.progress === 'string' ? j.progress : undefined, detail: typeof j.detail === 'string' ? j.detail : undefined,
      exitCode: typeof j.exitCode === 'number' ? j.exitCode : undefined, startedAt: asNumber(j.startedAt), finishedAt: typeof j.finishedAt === 'number' ? j.finishedAt : undefined,
      totalOutputBytes: asNumber(j.output?.total), owner: typeof j.owner === 'string' ? j.owner : undefined,
    })).filter((j) => j.id)
  }

  async readJobOutput(sessionId: string, jobId: string, from = 0): Promise<{ chunks: { at: number; text: string; channel?: string; gapBefore?: boolean }[]; next: number }> {
    const jobs = this.require('jobs')
    const raw = await this.call(() => Promise.resolve(jobs.readAt(jobId, from, sessionId)))
    const chunks = Array.isArray(raw?.chunks) ? raw.chunks.filter(isRecord).map((c: any) => ({ at: asNumber(c.at), text: asString(c.text), channel: typeof c.channel === 'string' ? c.channel : undefined, gapBefore: c.gapBefore === true || undefined })) : []
    return { chunks, next: asNumber(raw?.next, asNumber(raw?.total, from)) }
  }

  async killJob(sessionId: string, jobId: string): Promise<unknown> {
    const controller = this.require('jobController')
    return this.call(() => controller.kill({ sessionId, jobId }))
  }

  async subagentCatalog(sessionId: string): Promise<unknown[]> {
    const p = await this.projections(sessionId)
    const catalog = p?.values?.subagentCatalog
    return Array.isArray(catalog) ? catalog : []
  }

  async goalAction(sessionId: string, action: 'pause' | 'resume' | 'clear', ref?: string): Promise<unknown> {
    const goals = this.require('goals')
    const agent = await this.resolveAgent(sessionId)
    if (action === 'clear') return this.call(() => goals.clear(agent))
    const target = ref ?? ''
    return this.call(() => goals[action](agent, { id: target }))
  }

  async listFiles(sessionId: string, path = '.'): Promise<unknown> {
    const signal = AbortSignal.timeout(20_000)
    const { wf, scope } = await this.workspaceScope(sessionId, signal)
    if (!scope) throw new DshError('session/not-found', 404, '会话不存在')
    return this.call(() => wf.list(scope, path, signal))
  }

  async statFile(sessionId: string, path: string): Promise<{ absolutePath: string; version: string; bytes?: number }> {
    const signal = AbortSignal.timeout(20_000)
    const { wf, scope } = await this.workspaceScope(sessionId, signal)
    if (!scope) throw new DshError('session/not-found', 404, '会话不存在')
    return this.call(() => wf.stat(scope, path, signal))
  }

  async readFileText(sessionId: string, path: string, range: { offset?: number; limit?: number } = {}, signal = AbortSignal.timeout(30_000)): Promise<{ absolutePath: string; version: string; offset: number; text: string; lines: number; eof: boolean }> {
    const { wf, scope } = await this.workspaceScope(sessionId, signal)
    if (!scope) throw new DshError('session/not-found', 404, '会话不存在')
    return this.call(() => wf.read(scope, path, range, signal))
  }

  async readFileBytes(sessionId: string, path: string, options: { range?: { offset?: number; length?: number }; baseFile?: string } = {}, signal = AbortSignal.timeout(60_000)): Promise<{ absolutePath: string; version: string; data: Uint8Array; offset: number; eof: boolean; bytes?: number }> {
    const { wf, scope } = await this.workspaceScope(sessionId, signal)
    if (!scope) throw new DshError('session/not-found', 404, '会话不存在')
    return this.call(() => wf.readBytes(scope, path, options, signal))
  }

  /** Resolve a workspace-relative file after lexical and symlink containment checks. */
  /**
   * Resolve a local Markdown link from a transcript to a workspace-relative
   * preview target. Only files inside this session's workspace are readable;
   * absolute paths, ../ escapes and symlinks leaving the root are rejected.
   */
  async resolveWorkspaceLink(sessionId: string, href: string): Promise<{ path: string; name: string; bytes?: number }> {
    if (typeof href !== 'string' || !href.trim() || href.length > 8192 || href.includes('\0')) throw new DshError('bad-request', 400, '链接路径无效')
    let target = href.trim()
    if (/^file:\/\//i.test(target)) {
      try {
        const parsed = new URL(target)
        target = decodeURIComponent(parsed.pathname)
        if (/^\/[A-Za-z]:\//.test(target)) target = target.slice(1)
      } catch { throw new DshError('bad-request', 400, '文件链接格式无效') }
    } else {
      try { target = decodeURIComponent(target) } catch { /* keep raw path */ }
    }
    target = target.replace(/\\/g, '/')
    if (!target) throw new DshError('bad-request', 400, '链接路径为空')
    const signal = AbortSignal.timeout(20_000)
    const { wf, scope } = await this.workspaceScope(sessionId, signal)
    if (!scope?.workspaceRoot) throw new DshError('session/not-found', 404, '当前会话没有可浏览的工作区')
    const root = resolvePath(scope.workspaceRoot)
    const absolute = /^[A-Za-z]:\//.test(target) || target.startsWith('/') || target.startsWith('//')
    const candidate = absolute ? resolvePath(target) : resolvePath(root, ...target.split('/'))
    if (!isWithinRoot(root, candidate) || candidate === root) throw new DshError('forbidden', 403, '链接指向当前工作区之外，手机端仅可预览工作区内的文件')
    let stat: any
    try { stat = await this.call(() => wf.stat(scope, candidate, signal)) }
    catch { throw new DshError('not-found', 404, '链接目标不存在或当前无法读取') }
    const resolved = resolvePath(stat.absolutePath)
    if (!isWithinRoot(root, resolved) || resolved === root) throw new DshError('forbidden', 403, '链接目标指向当前工作区之外')
    const rel = relativePath(root, resolved).split(sep).join('/')
    if (!rel || rel === '.' || rel === '..' || rel.startsWith('../')) throw new DshError('forbidden', 403, '链接目标不在当前工作区内')
    return { path: rel, name: basename(resolved), ...(typeof stat.bytes === 'number' ? { bytes: stat.bytes } : {}) }
  }

  private async resolveWorkspaceFile(sessionId: string, relativePath: string, signal = AbortSignal.timeout(30_000)): Promise<{ wf: any; scope: any; absolutePath: string; stat: { absolutePath: string; version: string; bytes?: number } }> {
    const { wf, scope } = await this.workspaceScope(sessionId, signal)
    const safe = normalizeWorkspaceRelativePath(relativePath)
    if (!scope?.workspaceRoot) throw new DshError('session/not-found', 404, '会话工作区不存在')
    const root = resolvePath(scope.workspaceRoot)
    const candidate = resolvePath(root, ...safe.split('/'))
    if (!isWithinRoot(root, candidate) || candidate === root) throw new DshError('forbidden', 403, '只能读取当前工作区内的文件')
    const stat = await this.call(() => wf.stat(scope, candidate, signal))
    // Resolve symlinks through the provider's stat result before reading bytes.
    const resolved = resolvePath(stat.absolutePath)
    if (!isWithinRoot(root, resolved) || resolved === root) throw new DshError('forbidden', 403, '该路径指向工作区之外')
    return { wf, scope, absolutePath: resolved, stat: { absolutePath: resolved, version: String(stat.version ?? ''), ...(typeof stat.bytes === 'number' ? { bytes: stat.bytes } : {}) } }
  }

  /**
   * DSH 0.3's workspaceFiles exposes scopeOf(sessionId). DSH 0.2.x instead
   * accepts a plain { sessionId, workspaceRoot } scope, derived here from the
   * session's durable cwd without activating the agent.
   */
  private async workspaceScope(sessionId: string, signal: AbortSignal): Promise<{ wf: any; scope: any }> {
    const wf = this.require('workspaceFiles')
    if (typeof wf.scopeOf === 'function') return { wf, scope: await this.call(() => wf.scopeOf(sessionId, signal)) }
    const controller = this.require('sessionController')
    let cwd: string | undefined
    try {
      const listed = await controller.list({}, AbortSignal.timeout(10_000))
      const raw = Array.isArray(listed?.items) ? listed.items.find((s: any) => String(s?.sessionId ?? s?.id ?? '') === sessionId) : undefined
      cwd = typeof raw?.cwd === 'string' && raw.cwd ? raw.cwd : undefined
    } catch { /* try resolving the session header below */ }
    if (!cwd) {
      try {
        const agent = await this.resolveAgent(sessionId)
        const value = agent?.session?.header?.cwd ?? agent?.session?.cwd ?? agent?.header?.cwd
        if (typeof value === 'string' && value) cwd = value
      } catch { /* fall through to not available */ }
    }
    return { wf, scope: cwd ? { sessionId, workspaceRoot: cwd } : undefined }
  }

  async readWorkspaceText(sessionId: string, relativePath: string, range: { offset?: number; limit?: number } = {}, signal = AbortSignal.timeout(30_000)): Promise<{ absolutePath: string; version: string; offset: number; text: string; lines: number; eof: boolean; bytes?: number }> {
    const target = await this.resolveWorkspaceFile(sessionId, relativePath, signal)
    const value = await this.call(() => target.wf.read(target.scope, target.absolutePath, range, signal))
    return { ...value, ...(typeof value.bytes === 'number' ? { bytes: value.bytes } : typeof target.stat.bytes === 'number' ? { bytes: target.stat.bytes } : {}) }
  }

  async readWorkspaceBytes(sessionId: string, relativePath: string, signal = AbortSignal.timeout(60_000)): Promise<{ absolutePath: string; version: string; data: Uint8Array; offset: number; eof: boolean; bytes?: number }> {
    const target = await this.resolveWorkspaceFile(sessionId, relativePath, signal)
    const value = await this.call(() => target.wf.readBytes(target.scope, target.absolutePath, {}, signal))
    return { ...value, ...(typeof value.bytes === 'number' ? { bytes: value.bytes } : typeof target.stat.bytes === 'number' ? { bytes: target.stat.bytes } : {}) }
  }

  async readImageAttachment(image: TimelineImageDto): Promise<{ mediaType: string; bytes: number; width: number; height: number; data: Uint8Array }> {
    const attachments = this.require('attachments')
    try {
      const value = await attachments.readImage(image, AbortSignal.timeout(30_000))
      if (!(value?.data instanceof Uint8Array)) throw new Error('attachment data unavailable')
      return { mediaType: image.mediaType, bytes: image.bytes, width: image.width, height: image.height, data: value.data }
    } catch {
      // Missing, corrupted, or tampered metadata must not surface as an internal error.
      throw new DshError('bad-request', 400, '图片附件不存在或引用校验失败')
    }
  }

  /** Read a message-aligned page strictly before the caller's oldest loaded event seq. */
  async historyPage(sessionId: string, beforeSeq: number, maxMessages = 80): Promise<{ records: unknown[]; hasMore: boolean; cursor?: number }> {
    const controller = this.require('sessionController')
    const raw = await this.call(() => controller.events({ address: { kind: 'session', sessionId }, beforeSeq, maxMessages }, AbortSignal.timeout(30_000)))
    return { records: Array.isArray(raw?.records) ? raw.records : [], hasMore: raw?.hasMore === true, ...(typeof raw?.cursor === 'number' ? { cursor: raw.cursor } : {}) }
  }

  /** Capture a bounded raw opening snapshot for adapter development and diagnostics. */
  async captureFollow(sessionId: string, maxFrames = 4, timeoutMs = 1200): Promise<unknown[]> {
    const controller = this.require('sessionController')
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), timeoutMs)
    const frames: unknown[] = []
    try {
      const iterable = controller.follow({ address: { kind: 'session', sessionId }, activate: false, assistantStream: true }, abort.signal)
      for await (const frame of iterable) {
        frames.push(frame)
        if (frames.length >= maxFrames) break
      }
    } catch (error) {
      if (!abort.signal.aborted) throw error
    } finally {
      clearTimeout(timer)
      abort.abort()
    }
    return JSON.parse(JSON.stringify(frames, (_k, v: unknown) => typeof v === 'bigint' ? String(v) : v))
  }

  follow(sessionId: string, signal: AbortSignal, options: { activate?: boolean } = {}): AsyncIterable<FollowFrameLike> {
    const controller = this.require('sessionController')
    return controller.follow({ address: { kind: 'session', sessionId }, activate: options.activate === true, assistantStream: true }, signal)
  }

  /** Read the passive opening snapshot (no agent activation) for artifact discovery. */
  async readSnapshot(sessionId: string): Promise<{ header: Record<string, unknown>; records: unknown[]; cursor: number; projections?: Record<string, unknown> }> {
    const controller = this.require('sessionController')
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 12_000)
    try {
      const iterable = controller.follow({ address: { kind: 'session', sessionId }, activate: false, assistantStream: false }, abort.signal)
      for await (const frame of iterable) {
        if (frame?.type === 'snapshot') {
          abort.abort()
          return {
            header: isRecord(frame.header) ? frame.header : {},
            records: Array.isArray(frame.records) ? frame.records : [],
            cursor: asNumber(frame.cursor),
            projections: isRecord(frame.projections) && isRecord(frame.projections.values) ? frame.projections.values : undefined,
          }
        }
      }
      throw new DshError('session/not-found', 404, '会话不存在或无法读取')
    } catch (error) {
      this.mapError(error)
    } finally {
      clearTimeout(timer)
      abort.abort()
    }
  }

  async renderOfficePdf(sessionId: string, path: string, signal: AbortSignal): Promise<{ data: Uint8Array; missingFonts: string[]; absolutePath: string; version: string }> {
    const office = this.require('officeKit')
    const { scope } = await this.workspaceScope(sessionId, signal)
    if (!scope) throw new DshError('session/not-found', 404, '会话不存在')
    return this.call(() => office.render(scope, path, 'foreground', signal))
  }

  workspaceChangesService(): any {
    return this.service('workspaceChanges')
  }

  /**
   * Mirror the PC's optional voice-input bundle. No service means the feature
   * is off; the mobile UI must not offer its own unrelated speech provider.
   */
  async voiceStatus(): Promise<VoiceStatusDto> {
    const controller = this.service('speechController')
    const registry = this.service('speechToText')
    const unavailable = (phase: string): VoiceStatusDto => ({ enabled: true, ready: false, phase, maxDurationSeconds: 120, maxAudioBytes: 4 * 1024 * 1024 })
    if (!controller && !registry) return { enabled: false, ready: false, maxDurationSeconds: 120, maxAudioBytes: 4 * 1024 * 1024 }
    let catalog: Record<string, any>
    try {
      if (controller && typeof controller.catalog === 'function') catalog = asRecord(await Promise.resolve(controller.catalog()))
      else if (registry && typeof registry.snapshot === 'function') catalog = asRecord(await Promise.resolve(registry.snapshot()))
      else return unavailable('unavailable')
    } catch {
      // The PC plugin is mounted but its current discovery failed. Keep the
      // entry visible (the user enabled voice input) and explain on tap.
      return unavailable('failed')
    }
    const providers = Array.isArray(catalog.providers) ? catalog.providers.filter(isRecord) : []
    const selection = asRecord(catalog.selection)
    const selectedId = asString(selection.providerId, '')
    const selected = providers.find((p: Record<string, any>) => asString(asRecord(p.info).id, asString(p.id, '')) === selectedId) ?? (selectedId ? undefined : providers[0])
    const info: Record<string, any> = selected ? { ...asRecord(selected.info), ...selected } : {}
    const preparation = selected ? asRecord(selected.preparation) : undefined
    const phase = selected ? asString(preparation?.phase, 'ready') : 'unavailable'
    const ready = Boolean(selected) && VOICE_RECORDABLE_PHASES.has(phase)
    const duration = asNumber(catalog.maxDurationSeconds, 120)
    const bytes = asNumber(catalog.maxAudioBytes, 4 * 1024 * 1024)
    const id = asString(info?.id, selectedId)
    const name = asString(info?.name, id)
    const location = info?.location === 'host-local' ? 'host-local' as const : info?.location === 'cloud' ? 'cloud' as const : undefined
    return {
      enabled: true,
      ready,
      ...(selected && id ? { provider: { id, name, ...(location ? { location } : {}) } } : {}),
      phase,
      ...(typeof selection.language === 'string' && selection.language ? { language: selection.language } : {}),
      maxDurationSeconds: Number.isFinite(duration) && duration > 0 ? Math.min(300, Math.floor(duration)) : 120,
      maxAudioBytes: Number.isFinite(bytes) && bytes >= 44 ? Math.floor(bytes) : 4 * 1024 * 1024,
    }
  }

  /** Transcribe one complete 16 kHz mono PCM16 WAV using the PC's selected DSH provider. */
  async transcribeVoice(audioBase64: string, signal: AbortSignal): Promise<VoiceTranscriptionDto> {
    const controller = this.service('speechController')
    if (!controller || typeof controller.transcribe !== 'function') {
      if (!this.service('speechToText')) throw new DshError('voice/disabled', 409, '电脑端尚未开启语音输入')
      throw new DshError('voice/unavailable', 503, '当前 DSH 版本不支持移动端语音转写')
    }
    try {
      const catalog = asRecord(typeof controller.catalog === 'function' ? await Promise.resolve(controller.catalog()) : {})
      const selection = asRecord(catalog.selection)
      const request: Record<string, unknown> = { audioBase64 }
      // Pin the provider/language currently selected on the PC so a settings
      // change during recording cannot redirect an in-flight utterance.
      if (typeof selection.providerId === 'string' && selection.providerId) request.providerId = selection.providerId
      if (typeof selection.language === 'string' && selection.language) request.language = selection.language
      const value = asRecord(await controller.transcribe(request, signal))
      const text = asString(value.text, '').trim()
      const audioSeconds = asNumber(value.audioSeconds, NaN)
      const inferenceSeconds = asNumber(value.inferenceSeconds, NaN)
      return {
        ok: true,
        text,
        ...(Number.isFinite(audioSeconds) ? { audioSeconds } : {}),
        ...(Number.isFinite(inferenceSeconds) ? { inferenceSeconds } : {}),
      }
    } catch (error) {
      throw voiceError(error, signal)
    }
  }

  /** TextEncoder is kept here for follow-up binary protocol work without importing DOM libs in Host. */
  encode(value: string): Uint8Array {
    return enc.encode(value)
  }
}

const VOICE_RECORDABLE_PHASES = new Set(['ready', 'standby', 'waking'])

function asRecord(value: unknown): Record<string, any> {
  return isRecord(value) ? value : {}
}

/** Keep provider diagnostics out of the phone UI; route by stable DSH failure codes. */
function voiceError(error: unknown, signal?: AbortSignal): DshError {
  if (error instanceof DshError) return error
  const value = asRecord(error)
  const code = asString(value.code, '')
  const details = asRecord(value.details)
  const failure = asString(details.code, asString(value.failureCode, ''))
  const diagnostic = `${code} ${failure} ${error instanceof Error ? error.message : ''}`.toLowerCase()
  if (signal?.aborted || /cancel|abort/.test(`${code} ${failure}`.toLowerCase())) return new DshError('voice/cancelled', 409, '语音识别已取消')
  if (failure === 'invalid-audio' || /invalid-audio|encoding-or-size/.test(code) || /audio.*(?:invalid|exceeds|size)|invalid.*(?:wav|audio)|canonical base64/.test(diagnostic)) {
    return new DshError('voice/invalid-audio', 400, '录音为空、格式不受支持或超过时长限制，请重新录制')
  }
  const messages: Record<string, [string, number, string]> = {
    'sign-in-required': ['voice/sign-in-required', 409, '电脑端语音识别尚未准备好：请先在 DSH 电脑端登录 DeepSeek，或完成本地语音模型准备'],
    'api-key-invalid': ['voice/api-key', 409, '电脑端语音识别的 DeepSeek 凭据无效，请在 DSH 电脑端检查账号或 API Key'],
    'rate-limited': ['voice/rate-limited', 429, '语音识别请求过于频繁，请稍后再试'],
    'quota-exceeded': ['voice/quota', 402, '电脑端语音识别额度不足，请在 DSH 电脑端检查账号或切换识别服务'],
    'service-unavailable': ['voice/unavailable', 503, '当前无法连接电脑端的语音识别服务，请稍后重试或在电脑端切换识别模型'],
    'timeout': ['voice/timeout', 504, '语音识别超时，请重试或缩短录音'],
    'service-error': ['voice/failed', 502, '电脑端语音识别失败，请稍后重试'],
  }
  const known = messages[failure]
  if (known) return new DshError(known[0], known[1], known[2])
  if (/timeout|timedout/.test(code)) return new DshError('voice/timeout', 504, '语音识别超时，请重试或缩短录音')
  return new DshError('voice/failed', 502, '电脑端语音识别失败，请稍后重试')
}

function firstNonEmpty(...values: unknown[]): string {
  for (const v of values) if (typeof v === 'string' && v.trim()) return v.trim()
  return ''
}

function normalizeSelection(value: unknown): ModelSelectionDto | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.provider !== 'string' || typeof value.model !== 'string') return undefined
  return {
    provider: value.provider,
    model: value.model,
    ...(typeof value.reasoningEffort === 'string' ? { reasoningEffort: value.reasoningEffort } : {}),
  }
}
