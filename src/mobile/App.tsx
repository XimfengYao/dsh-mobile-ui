import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown, ArrowLeft, ArrowUp, Brain, Check, CheckCircle2, ChevronDown, CircleAlert, Clock3,
  Copy, FileText, FolderOpen, GitBranch, LoaderCircle, Menu, MessageCircle, Mic, Moon, MoreHorizontal,
  Paperclip, Pencil, Plus, RefreshCw, Search, SendHorizontal, Settings2, Smartphone, Sparkles, Square,
  Sun, Trash2, Wrench, X, XCircle, ListTodo, Target,
} from 'lucide-react'
import type {
  ArtifactRefDto, DeviceView, ModelCatalogDto, ModelSelectionDto, PendingInteractionDto,
  QuestionDto, SessionSummaryDto, TimelineImageDto, TimelineItemDto, TimelineSnapshotDto, TimelineStateDto, VoiceStatusDto,
  WorkspaceDto,
} from '../contracts/protocol.ts'
import {
  answerInteraction, api, applyPatch, applySnapshot, applyState, cancelTurn, connectStream,
  createSession, createWorkspace, deleteWorkspace, deviceName, executeCommand, forkSession, getArtifactManifest, getCommands, getHistory, getJobOutput, getJobs, getModels, getPresets, getReferences, getSessionAuth, getSubagents, killJob,
  getVoiceStatus, listArtifacts, listSessions, listWorkspaces, logout, onUnauthorized, optimizePrompt, prependHistory, redeemTicket, timelineImageUrl, transcribeVoice,
  renameSession, renameWorkspace, resolveConversationLink, selectModel, sendPrompt, updateQueue, uploadAttachment, type BootMeta, type CommandInfo, type ConversationLinkTarget,
} from './api.ts'
import { ArtifactViewer } from './ArtifactViewer.tsx'
import { Markdown } from './Markdown.tsx'
import { WorkspaceFilePreview, WorkspaceFilesPanel } from './WorkspaceFiles.tsx'
import { artifactsForLatestTurn } from './artifacts-scope.ts'
import { groupTimelineItems, processGroupActive } from './process-groups.ts'
import { DirectoryPickerOverlay, WorkspaceActionsSheet } from './WorkspaceTools.tsx'
import { fitComposerInput } from './composer-size.ts'
import { composerPrimaryAction, isComposerSubmitKey } from './composer-actions.ts'
import { appendTranscript, captureFailureText, formatRecordingTime, voiceNotReadyText, VoiceCaptureError, VoiceRecorder, wavBase64 } from './voice.ts'

function ago(ts: number): string {
  const diff = Math.max(0, Date.now() - ts)
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

interface LinkPreviewState { href: string; loading: boolean; target?: ConversationLinkTarget; error?: string }

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

export function App() {
  const [phase, setPhase] = useState<'boot' | 'pair' | 'ready'>('boot')
  const [device, setDevice] = useState<DeviceView | null>(null)
  const [meta, setMeta] = useState<BootMeta | null>(null)
  const [pairError, setPairError] = useState('')
  const [dark, setDark] = useState<boolean>(() => localStorage.getItem('dshmw-theme') === 'dark' || (localStorage.getItem('dshmw-theme') == null && matchMedia('(prefers-color-scheme:dark)').matches))
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('dshmw-theme', dark ? 'dark' : 'light') }, [dark])
  useEffect(() => { onUnauthorized(() => { setPhase('pair'); setDevice(null) }) }, [])

  const redeem = useCallback(async (raw: string) => {
    let ticket = raw.trim()
    try { const u = new URL(ticket); const f = new URLSearchParams((u.hash || '').replace(/^#/, '')); if (f.has('pair')) ticket = f.get('pair')!; else if (u.searchParams.has('ticket')) ticket = u.searchParams.get('ticket')! } catch { /* raw ticket */ }
    ticket = ticket.replace(/^#?pair=/, '')
    if (!ticket) { setPairError('请输入配对票或完整的配对链接'); return }
    setPairError('')
    try {
      const r = await redeemTicket(ticket)
      const auth = await getSessionAuth()
      setDevice(auth.device ?? r.device); setMeta(auth.meta); setPhase('ready')
      try { history.replaceState(null, '', location.pathname) } catch { /* ignore */ }
    } catch (e: any) { setPairError(e.message || '配对失败') }
  }, [])

  useEffect(() => {
    if (!location.protocol.startsWith('https') && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return
    if (!('serviceWorker' in navigator)) return
    const sw = navigator.serviceWorker
    const hadController = Boolean(sw.controller)
    let reloading = false
    let registration: ServiceWorkerRegistration | undefined
    // A newer shell may replace the worker while this page is open. Reload
    // once so the already-running old JS cannot keep showing stale UI.
    const onControllerChange = () => { if (hadController && !reloading) { reloading = true; location.reload() } }
    const check = () => { if (document.visibilityState !== 'hidden') void registration?.update().catch(() => undefined) }
    sw.addEventListener('controllerchange', onControllerChange)
    void sw.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
      registration = reg
      return reg.update()
    }).catch(() => undefined)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    const timer = window.setInterval(check, 5 * 60_000)
    return () => {
      sw.removeEventListener('controllerchange', onControllerChange)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      clearInterval(timer)
    }
  }, [])
  useEffect(() => {
    const fromHash = (location.hash.match(/(?:pair|ticket)=([^&]+)/) ?? [])[1]
    if (fromHash) { history.replaceState(null, '', location.pathname + location.search); void redeem(decodeURIComponent(fromHash)); return }
    void getSessionAuth().then((r) => { setDevice(r.device); setMeta(r.meta); setPhase('ready') }).catch(() => setPhase('pair'))
  }, [redeem])

  if (phase === 'boot') return <div className="boot-screen"><div className="brand-mark"><span className="brand-wave" /></div><LoaderCircle className="spin" size={20} /></div>
  if (phase === 'pair') return <PairScreen error={pairError} initialDevice={device} meta={meta} onPair={redeem} dark={dark} toggleTheme={() => setDark((x) => !x)} />
  return <Shell device={device} meta={meta} dark={dark} toggleTheme={() => setDark((x) => !x)} onSignedOut={() => { setPhase('pair'); setDevice(null) }} />
}

function PairScreen({ error, onPair, meta, dark, toggleTheme }: { error: string; initialDevice?: DeviceView | null; meta?: BootMeta | null; onPair(raw: string): Promise<void>; dark: boolean; toggleTheme(): void }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => { e.preventDefault(); if (!value.trim() || busy) return; setBusy(true); await onPair(value); setBusy(false) }
  return (
    <div className="pair-screen">
      <button type="button" className="theme-float" onClick={toggleTheme} aria-label="切换主题">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
      <div className="pair-art"><div className="pair-orbit orbit-a" /><div className="pair-orbit orbit-b" /><div className="pair-phone"><Smartphone size={34} strokeWidth={1.5} /></div></div>
      <div className="pair-copy"><div className="eyebrow">DeepSeek Harness · Mobile</div><h1>把电脑上的任务<br />带到手边。</h1><p>通过你自己的安全域名连接 DSH。配对一次，这台设备会一直保留访问权，直到你在电脑上撤销。</p></div>
      <form className="pair-card" onSubmit={submit}>
        <label htmlFor="pair-input">配对链接或配对票</label>
        <textarea id="pair-input" rows={2} value={value} onChange={(e) => setValue(e.target.value)} placeholder="打开电脑生成的链接，或粘贴到这里" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        {error ? <div className="inline-error"><CircleAlert size={15} />{error}</div> : null}
        <button type="submit" className="primary-wide" disabled={!value.trim() || busy}>{busy ? <LoaderCircle className="spin" size={18} /> : <Sparkles size={17} />}配对这台设备</button>
        <p className="pair-hint">在电脑端 DSH 的「手机访问」中生成配对票 · {meta?.version ? `Host ${meta.version}` : '等待连接'}</p>
      </form>
    </div>
  )
}

interface ShellProps { device: DeviceView | null; meta: BootMeta | null; dark: boolean; toggleTheme(): void; onSignedOut(): void }

function Shell({ device, meta, dark, toggleTheme, onSignedOut }: ShellProps) {
  const [sessions, setSessions] = useState<(SessionSummaryDto & { snippet?: string })[]>([])
  const [allSessions, setAllSessions] = useState<(SessionSummaryDto & { snippet?: string })[]>([])
  const [workspaces, setWorkspaces] = useState<WorkspaceDto[]>([])
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(() => sessionStorage.getItem('dshmw-session') || null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState<'new' | 'account' | null>(null)
  const [browseFiles, setBrowseFiles] = useState<{ sessionId: string; workspaceName?: string } | null>(null)
  const [dirPickerOpen, setDirPickerOpen] = useState(false)
  const [wsMenuKey, setWsMenuKey] = useState<string | null>(null)
  const [wsAction, setWsAction] = useState<{ workspaceId: string; mode: 'menu' | 'rename' | 'delete' } | null>(null)
  const [workspaceNotice, setWorkspaceNotice] = useState('')
  const [workspacePick, setWorkspacePick] = useState('')
  const [presets, setPresets] = useState<{ id: string; name?: string; description?: string }[]>([])
  const [presetPick, setPresetPick] = useState('')
  const [creating, setCreating] = useState(false)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => { try { return new Set(JSON.parse(sessionStorage.getItem('dshmw-ws-open') || '[]')) } catch { return new Set() } })
  const [hasGroupPreference, setHasGroupPreference] = useState<boolean>(() => sessionStorage.getItem('dshmw-ws-open') !== null)
  const active = allSessions.find((s) => s.id === activeId) ?? sessions.find((s) => s.id === activeId)
  const refresh = useCallback(async (q = '') => {
    try { const r = await listSessions(q); setSessions(r.items); if (!q.trim()) setAllSessions(r.items); setError('') }
    catch (e: any) { setError(e.message || '加载会话失败') }
    finally { setLoading(false); setSearching(false) }
  }, [])
  const loadAll = useCallback(async () => { await Promise.all([refresh(''), listWorkspaces().then((r) => setWorkspaces(r.items)).catch(() => undefined)]) }, [refresh])
  useEffect(() => { void loadAll(); void getPresets().then((r) => setPresets(r.items)).catch(() => undefined) }, [loadAll])
  useEffect(() => {
    if (!query.trim()) { setSearching(false); setSessions(allSessions); return }
    setSearching(true)
    const timer = setTimeout(() => { void refresh(query) }, 240)
    return () => clearTimeout(timer)
  }, [query, refresh])
  const open = (id: string) => { setActiveId(id); sessionStorage.setItem('dshmw-session', id) }
  const back = () => { setActiveId(null); sessionStorage.removeItem('dshmw-session'); void refresh(query) }
  const createNew = async (preset?: string) => {
    if (creating) return
    setCreating(true)
    try {
      const chosenPreset = preset ?? presetPick
      const body = { ...(workspacePick ? { workspaceId: workspacePick } : {}), ...(chosenPreset ? { agentPreset: chosenPreset } : {}) }
      const r = await createSession(body)
      setSheet(null); setWorkspacePick(''); setPresetPick(''); setWorkspaceNotice(''); setDirPickerOpen(false)
      await refresh(''); setQuery(''); open(r.sessionId)
    } catch (e: any) { setError(e.message || '无法新建会话') }
    finally { setCreating(false) }
  }
  const registerPickedWorkspace = async (path: string) => {
    const r = await createWorkspace(path)
    setWorkspaces((old) => [...old.filter((w) => w.id !== r.workspace.id), r.workspace])
    setWorkspacePick(r.workspace.id)
    setWorkspaceNotice(r.created ? `已新建工作区「${r.workspace.name}」，选择预设后即可开始对话` : `这个目录已是工作区，已为你选择「${r.workspace.name}」`)
    setDirPickerOpen(false)
    setSheet('new')
  }
  const renamePickedWorkspace = async (workspaceId: string, title: string) => {
    const r = await renameWorkspace(workspaceId, title)
    setWorkspaces((old) => old.map((w) => w.id === workspaceId ? r.workspace : w))
    setWsMenuKey(null)
    setWsAction(null)
  }
  const removeWorkspaceRegistration = async (workspaceId: string) => {
    await deleteWorkspace(workspaceId)
    setWorkspaces((old) => old.filter((w) => w.id !== workspaceId))
    if (workspacePick === workspaceId) setWorkspacePick('')
    setWsMenuKey(null)
    setWsAction(null)
    await refresh(query)
  }
  const quickNewInWorkspace = async (group: { workspaceId?: string; path: string }) => {
    const r = await createSession(group.workspaceId ? { workspaceId: group.workspaceId } : group.path ? { cwd: group.path } : {})
    setWsMenuKey(null)
    await refresh(''); setQuery(''); open(r.sessionId)
  }
  const wsName = new Map(workspaces.map((w) => [w.id, w.name]))
  const roots = sessions.filter((s) => !(s.origin === 'subagent' && s.parentSessionId))
  const childCounts = new Map<string, number>()
  const runningChildren = new Map<string, number>()
  for (const child of allSessions) {
    if (!(child.origin === 'subagent' && child.parentSessionId)) continue
    childCounts.set(child.parentSessionId, (childCounts.get(child.parentSessionId) ?? 0) + 1)
    if (child.running || child.phase === 'running') runningChildren.set(child.parentSessionId, (runningChildren.get(child.parentSessionId) ?? 0) + 1)
  }
  const groupedMap = new Map<string, { key: string; name: string; path: string; workspaceId?: string; rows: typeof roots }>()
  for (const s of roots) {
    const key = s.workspaceId ? `ws:${s.workspaceId}` : `dir:${(s.cwd ?? 'default').toLowerCase()}`
    // The live workspace registry wins over session-list snapshots, so a rename
    // is reflected immediately on home without waiting for sessions to refresh.
    const name = (s.workspaceId ? (wsName.get(s.workspaceId) || s.workspaceName) : undefined) || basename(s.cwd || '') || '其他会话'
    let group = groupedMap.get(key)
    if (!group) { group = { key, name, path: s.cwd || '', ...(s.workspaceId ? { workspaceId: s.workspaceId } : {}), rows: [] }; groupedMap.set(key, group) }
    group.rows.push(s)
  }
  const groups = [...groupedMap.values()].map((g) => ({ ...g, rows: g.rows.slice().sort((a, b) => b.updatedAt - a.updatedAt), latest: Math.max(...g.rows.map((r) => r.updatedAt)) })).sort((a, b) => b.latest - a.latest)
  const pickedWorkspace = workspaces.find((w) => w.id === workspacePick)
  const actionWorkspace = wsAction ? workspaces.find((w) => w.id === wsAction.workspaceId) : undefined
  const toggleGroup = (key: string) => {
    setHasGroupPreference(true)
    setExpandedGroups((old) => {
      const next = new Set(old)
      if (next.has(key)) next.delete(key); else next.add(key)
      sessionStorage.setItem('dshmw-ws-open', JSON.stringify([...next]))
      return next
    })
  }
  const activeChildren = activeId ? allSessions.filter((s) => s.origin === 'subagent' && s.parentSessionId === activeId) : []
  const parentSession = active?.parentSessionId ? allSessions.find((s) => s.id === active.parentSessionId) : undefined
  if (activeId) return <ChatScreen key={activeId} session={active} sessionId={activeId} childSessions={activeChildren} parentSession={parentSession} onBack={active?.parentSessionId ? () => open(active.parentSessionId!) : back} onOpenSession={(id) => open(id)} dark={dark} toggleTheme={toggleTheme} />
  return (
    <div className="home">
      <header className="home-top">
        <div className="home-brand"><div className="brand-mark small"><span className="brand-wave" /></div><div><strong>@maplebytes/dsh-mobile-ui</strong><span>DeepSeek Harness</span></div></div>
        <div className="home-actions">
          <button type="button" className="icon-btn round" onClick={toggleTheme} aria-label="切换主题">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button type="button" className="avatar-btn" onClick={() => setSheet('account')} aria-label="设备与账户"><span>{device?.name?.slice(0, 1) ?? 'M'}</span><i className={meta?.capabilities ? 'online' : ''} /></button>
        </div>
      </header>
      <section className="home-hero">
        <div className="eyebrow"><span className="pulse-dot" />已连接 · {device?.name ?? '我的设备'}</div>
        <h1>继续工作，<br />不必回到桌前。</h1>
        <button type="button" className="new-chat-btn" onClick={() => { setWorkspaceNotice(''); setSheet('new') }}><Plus size={19} />新会话</button>
      </section>
      <div className="home-search"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索会话或消息" aria-label="搜索会话" />{searching ? <LoaderCircle className="spin muted" size={16} /> : query ? <button type="button" className="plain-icon" onClick={() => setQuery('')} aria-label="清除搜索"><X size={15} /></button> : null}</div>
      {false && workspaces.length > 1 && !query ? <div className="workspace-rail"><FolderOpen size={14} /><span>{workspaces.length} 个工作区</span><div className="workspace-names">{workspaces.slice(0, 3).map((w) => <span key={w.id}>{w.name}</span>)}</div></div> : null}
      <div className="section-head"><h2>{query ? '搜索结果' : '按工作区'}</h2><span>{roots.length}</span><button type="button" className="refresh-btn" onClick={() => { setLoading(true); void refresh(query) }} aria-label="刷新"><RefreshCw size={15} className={loading ? 'spin' : ''} /></button></div>
      {error ? <div className="home-error"><CircleAlert size={16} />{error}<button type="button" onClick={() => void refresh(query)}>重试</button></div> : null}
      {loading && !roots.length ? <div className="session-skeletons">{[0, 1, 2].map((i) => <div className="skeleton-card" key={i}><i /><div><b /><em /></div></div>)}</div> : roots.length === 0 && !error ? (
        <div className="home-empty"><div className="empty-glyph"><MessageCircle size={25} /></div><strong>{query ? '没有找到相关会话' : '还没有会话'}</strong><p>{query ? '换个关键词试试' : '从手机开始一个新的任务，它会在电脑上同步出现。'}</p>{!query ? <button type="button" className="ghost-btn" onClick={() => { setWorkspaceNotice(''); setSheet('new') }}><Plus size={15} />开始新会话</button> : null}</div>
      ) : null}
      {groups.map((g, gi) => {
        const groupOpen = Boolean(query.trim()) || (hasGroupPreference ? expandedGroups.has(g.key) : gi === 0)
        const runningCount = g.rows.filter((s) => s.running || s.phase === 'running').length
        return <section className={`ws-group ${groupOpen ? 'open' : ''} ${wsMenuKey === g.key ? 'menu-open' : ''}`} key={g.key}>
          <div className="ws-group-head-row">
            <button type="button" className="ws-group-head" onClick={() => toggleGroup(g.key)} aria-expanded={groupOpen}>
              <span className="ws-folder"><FolderOpen size={17} /></span>
              <span className="ws-group-copy"><strong>{g.name}</strong><small>{g.rows.length} 个会话{runningCount ? ` · ${runningCount} 个运行中` : ''}{g.path ? ` · ${g.path}` : ''}</small></span>
              {runningCount ? <span className="ws-live"><i />{runningCount}</span> : null}
              <ChevronDown size={17} className="ws-chevron" />
            </button>
            <button type="button" className="ws-more-btn" onClick={() => setWsMenuKey((current) => current === g.key ? null : g.key)} aria-label={`${g.name} 工作区快捷操作`} aria-haspopup="menu" aria-expanded={wsMenuKey === g.key} title="工作区操作"><MoreHorizontal size={20} /></button>
          </div>
          {wsMenuKey === g.key ? <><div className="ws-menu-scrim" onClick={() => setWsMenuKey(null)} /><div className="ws-menu" role="menu" aria-label={`${g.name} 工作区快捷操作`}>
            <button type="button" role="menuitem" disabled={creating} onClick={() => { setError(''); void quickNewInWorkspace(g).catch((e: any) => setError(e?.message || '新建会话失败')) }}><span className="ws-menu-icon primary"><Plus size={16} /></span><span><strong>新建会话</strong><small>在此工作区立即开始</small></span></button>
            <button type="button" role="menuitem" onClick={() => { setWsMenuKey(null); setBrowseFiles({ sessionId: g.rows[0]!.id, workspaceName: g.name }) }}><span className="ws-menu-icon"><FolderOpen size={16} /></span><span><strong>文件预览</strong><small>只读查看工作区文件</small></span></button>
            {g.workspaceId ? <><button type="button" role="menuitem" onClick={() => { setWsMenuKey(null); setWsAction({ workspaceId: g.workspaceId!, mode: 'rename' }) }}><span className="ws-menu-icon"><Pencil size={16} /></span><span><strong>重命名工作区</strong><small>仅修改显示名称</small></span></button>
              <button type="button" role="menuitem" className="danger" onClick={() => { setWsMenuKey(null); setWsAction({ workspaceId: g.workspaceId!, mode: 'delete' }) }}><span className="ws-menu-icon danger"><Trash2 size={15} /></span><span><strong>移除工作区</strong><small>保留电脑目录和会话</small></span></button></> : null}
          </div></> : null}
          {groupOpen ? <div className="ws-group-body">{g.rows.map((s) => {
            const running = s.running || s.phase === 'running'; const waiting = s.pending?.length > 0 || s.phase === 'waiting'
            const kids = childCounts.get(s.id) ?? 0; const kidsRunning = runningChildren.get(s.id) ?? 0
            return <button type="button" className={`session-card ${running ? 'is-running' : ''}`} key={s.id} onClick={() => open(s.id)}>
              <div className={`session-icon ${running ? 'running' : waiting ? 'waiting' : ''}`}>{running ? <span className="typing-dots"><i /><i /><i /></span> : waiting ? <CircleAlert size={18} /> : s.blank ? <Plus size={18} /> : <MessageCircle size={18} />}</div>
              <div className="session-main"><div className="session-title-row"><strong>{s.title || '新会话'}</strong>{running ? <span className="live-badge"><i />运行中</span> : waiting ? <span className="wait-badge">待处理</span> : null}</div><div className="session-meta"><span>{ago(s.updatedAt)}</span>{kids ? <><span className="dot-sep">·</span><span className="kinship">{kidsRunning ? <span className="pulse-dot mini" /> : null}{kids} 个子会话</span></> : null}</div>{s.snippet ? <p className="session-snippet">{s.snippet}</p> : null}</div>
              <ChevronDown size={17} className="session-chevron" />
            </button>
          })}</div> : null}
        </section>
      })}
      {false && <div className="session-list">{sessions.map((s) => {
        const running = s.running || s.phase === 'running'; const waiting = s.pending?.length > 0 || s.phase === 'waiting'
        return <button type="button" className={`session-card ${running ? 'is-running' : ''}`} key={s.id} onClick={() => open(s.id)}>
          <div className={`session-icon ${running ? 'running' : waiting ? 'waiting' : ''}`}>{running ? <span className="typing-dots"><i /><i /><i /></span> : waiting ? <CircleAlert size={18} /> : s.blank ? <Plus size={18} /> : <MessageCircle size={18} />}</div>
          <div className="session-main"><div className="session-title-row"><strong>{s.title || '新会话'}</strong>{running ? <span className="live-badge"><i />运行中</span> : waiting ? <span className="wait-badge">待处理</span> : null}</div><div className="session-meta"><span>{ago(s.updatedAt)}</span><span className="dot-sep">·</span><span>{s.workspaceName || basename(s.cwd || '') || '默认工作区'}</span></div>{s.snippet ? <p className="session-snippet">{s.snippet}</p> : null}</div>
          <ChevronDown size={17} className="session-chevron" />
        </button>
      })}</div>}
      {sheet === 'new' ? <div className="sheet-backdrop" onClick={() => setSheet(null)}><div className="bottom-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top"><div className="sheet-handle" /><div className="sheet-head"><div><span className="eyebrow">New conversation</span><h2>从哪里开始？</h2></div><button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="关闭"><X size={19} /></button></div></div><div className="sheet-body">
        <label className="field-label" htmlFor="ws-pick">工作区</label>
        <div className="ws-pick-row"><div className="select-wrap"><select id="ws-pick" value={workspacePick} onChange={(e) => { setWorkspaceNotice(''); setWorkspacePick(e.target.value) }}><option value="">跟随当前默认目录</option>{workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select><ChevronDown size={15} /></div><button type="button" className="ws-new-trigger" onClick={() => setDirPickerOpen(true)} aria-label="新建工作区并选择电脑目录"><Plus size={16} />新建工作区</button></div>
        {pickedWorkspace?.path ? <p className="ws-pick-path"><FolderOpen size={13} /><span>{pickedWorkspace.path}</span></p> : <p className="ws-pick-path muted">可选择已有工作区，或新建工作区并浏览电脑上的任意目录。</p>}
        {workspaceNotice ? <div className="ws-created-notice" role="status"><CheckCircle2 size={15} /><span>{workspaceNotice}</span></div> : null}
        {presets.length > 1 ? <><label className="field-label" style={{ marginTop: 14 }}>Agent 预设</label><div className="preset-chips">{presets.map((p) => <button type="button" key={p.id} className={presetPick === p.id ? 'active' : ''} onClick={() => setPresetPick(presetPick === p.id ? '' : p.id)} title={p.description}>{p.name || p.id}</button>)}</div></> : null}
        <button type="button" className="sheet-primary" disabled={creating} onClick={() => void createNew()}>{creating ? <LoaderCircle className="spin" size={18} /> : <Plus size={18} />}创建并开始对话</button>
        <p className="sheet-note">新工作区会登记到电脑端 DSH，只添加目录引用，不会复制或移动目录内的文件。新建后电脑端也会立即看到这个会话。</p>
      </div></div></div> : null}
      {sheet === 'account' ? <div className="sheet-backdrop" onClick={() => setSheet(null)}><div className="bottom-sheet account-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top"><div className="sheet-handle" /><div className="sheet-head"><div><span className="eyebrow">This device</span><h2>{device?.name ?? '移动设备'}</h2></div><button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="关闭"><X size={19} /></button></div></div><div className="sheet-body">
        <div className="account-detail"><span>配对于</span><strong>{new Date(device?.createdAt ?? Date.now()).toLocaleDateString('zh-CN')}</strong><span>最近使用</span><strong>{ago(device?.lastSeenAt ?? Date.now())}</strong><span>协议</span><strong>v{meta?.capabilities.protocol ?? 1}</strong><span>Host</span><strong>{meta?.version ?? '—'}</strong></div>
        <button type="button" className="danger-row" onClick={async () => { if (!confirm('解除这台手机的配对？下次需要重新生成配对票。')) return; try { await logout() } catch { /* ignore */ } onSignedOut() }}><Trash2 size={16} />解除此设备配对</button>
      </div></div></div> : null}
      {browseFiles ? <WorkspaceFilesPanel key={browseFiles.sessionId} sessionId={browseFiles.sessionId} workspaceName={browseFiles.workspaceName} onClose={() => setBrowseFiles(null)} /> : null}
      {dirPickerOpen ? <DirectoryPickerOverlay onClose={() => setDirPickerOpen(false)} onChoose={registerPickedWorkspace} /> : null}
      {actionWorkspace && wsAction ? <WorkspaceActionsSheet key={`${actionWorkspace.id}:${wsAction.mode}`} workspace={actionWorkspace} initialMode={wsAction.mode} onClose={() => setWsAction(null)} onNewSession={() => quickNewInWorkspace({ workspaceId: actionWorkspace.id, path: actionWorkspace.path ?? '' })} onRename={(title) => renamePickedWorkspace(actionWorkspace.id, title)} onDelete={() => removeWorkspaceRegistration(actionWorkspace.id)} /> : null}
    </div>
  )
}

function ChatScreen({ session, sessionId, childSessions = [], parentSession, onBack, onOpenSession, dark, toggleTheme }: { session?: SessionSummaryDto; sessionId: string; childSessions?: SessionSummaryDto[]; parentSession?: SessionSummaryDto; onBack(): void; onOpenSession(id: string): void; dark: boolean; toggleTheme(): void }) {
  interface Draft { key: string; file: File; name: string; type: 'image' | 'file'; previewUrl?: string; status: 'uploading' | 'ready' | 'error'; progress: number; receiptId?: string; error?: string }
  const [snap, setSnap] = useState<TimelineSnapshotDto | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [optimizing, setOptimizing] = useState(false)
  const [optimizedDraft, setOptimizedDraft] = useState<{ original: string; optimized: string; model?: string } | null>(null)
  const [optimizeError, setOptimizeError] = useState('')
  const [connection, setConnection] = useState<'connecting' | 'open' | 'retrying'>('connecting')
  const [streamError, setStreamError] = useState('')
  const [text, setText] = useState('')
  const textRef = useRef('')
  const optimizeAbortRef = useRef<AbortController | null>(null)
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusDto | null>(null)
  const [voiceStage, setVoiceStage] = useState<'idle' | 'starting' | 'recording' | 'transcribing'>('idle')
  const [voiceError, setVoiceError] = useState('')
  const [voiceElapsed, setVoiceElapsed] = useState(0)
  const voiceRecorderRef = useRef<VoiceRecorder | null>(null)
  const voiceAbortRef = useRef<AbortController | null>(null)
  const voiceClockRef = useRef<number | undefined>(undefined)
  const voiceLimitRef = useRef({ seconds: 120, bytes: 4 * 1024 * 1024 })
  const voiceBusyRef = useRef(false)
  const voiceFinishRef = useRef<() => void>(() => undefined)
  const voiceFinishingRef = useRef(false)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [mode, setMode] = useState<'queue' | 'steer'>('queue')
  const [modelOpen, setModelOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [artifacts, setArtifacts] = useState<ArtifactRefDto[]>([])
  const [viewArtifact, setViewArtifact] = useState<string | null>(null)
  const [answeredIds, setAnsweredIds] = useState<Set<string>>(new Set())
  const [nearBottom, setNearBottom] = useState(true)
  const [showJump, setShowJump] = useState(false)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [commands, setCommands] = useState<CommandInfo[]>([])
  const [refs, setRefs] = useState<{ path: string; kind?: string }[]>([])
  const [commandNotice, setCommandNotice] = useState('')
  const [tasksOpen, setTasksOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const [filesOpen, setFilesOpen] = useState(false)
  const [linkPreview, setLinkPreview] = useState<LinkPreviewState | null>(null)
  const [childrenOpen, setChildrenOpen] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const linkPreviewSeq = useRef(0)
  const nearBottomRef = useRef(true)
  const title = snap?.title && snap.title !== '新会话' ? snap.title : session?.title ?? '新会话'

  useEffect(() => { textRef.current = text }, [text])
  useEffect(() => () => { optimizeAbortRef.current?.abort() }, [])
  useEffect(() => { voiceBusyRef.current = voiceStage !== 'idle' }, [voiceStage])
  useEffect(() => {
    let disposed = false
    const load = async () => {
      try {
        const next = await getVoiceStatus()
        // Keep the active capture controls stable while the PC service is in
        // use; polling resumes updating the entry as soon as it settles.
        if (!disposed && !voiceBusyRef.current) setVoiceStatus(next)
      } catch { /* optional PC capability; absence/network blips never block chat */ }
    }
    void load()
    const onVisible = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(onVisible, 30_000)
    return () => {
      disposed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  useEffect(() => () => {
    voiceAbortRef.current?.abort()
    voiceAbortRef.current = null
    if (voiceClockRef.current !== undefined) window.clearInterval(voiceClockRef.current)
    voiceClockRef.current = undefined
    const recorder = voiceRecorderRef.current
    voiceRecorderRef.current = null
    if (recorder) void recorder.dispose()
  }, [])
  useEffect(() => { if (optimizedDraft && text !== optimizedDraft.optimized) setOptimizedDraft(null) }, [text, optimizedDraft])
  const fitComposer = useCallback(() => {
    const ta = inputRef.current
    if (!ta) return
    const { overflow } = fitComposerInput(ta, window.visualViewport?.height ?? window.innerHeight)
    if (!overflow) ta.scrollTop = 0
  }, [])
  // React has committed the new controlled value AND the feedback bar by the
  // time a layout effect runs, unlike the old requestAnimationFrame measure
  // which could read the stale one-line height on mobile Safari.
  useLayoutEffect(() => { fitComposer() }, [text, optimizedDraft, optimizeError, fitComposer])
  useEffect(() => {
    const onResize = () => fitComposer()
    window.visualViewport?.addEventListener('resize', onResize)
    window.addEventListener('resize', onResize)
    return () => {
      window.visualViewport?.removeEventListener('resize', onResize)
      window.removeEventListener('resize', onResize)
    }
  }, [fitComposer])

  useEffect(() => {
    let current: TimelineSnapshotDto | null = null
    const handle = connectStream(sessionId, {
      onConnection: setConnection,
      onFrame(frame) {
        if (frame.type === 'snapshot') {
          current = applySnapshot(current, frame.data)
          setSnap(current); setStreamError('')
          setHistoryLoading(false); setHistoryError('')
        } else if (frame.type === 'patch') {
          if (!current) return
          current = applyPatch(current, frame.revision, frame.ops); setSnap(current)
        } else if (frame.type === 'state') {
          if (!current) return
          current = applyState(current, frame.revision, frame.state); setSnap(current)
        } else if (frame.type === 'error') {
          setStreamError(frame.error.message)
        }
      },
    })
    return () => handle.close()
  }, [sessionId])

  const loadArtifacts = useCallback(() => {
    void listArtifacts(sessionId).then((r) => setArtifacts(r.items)).catch(() => undefined)
  }, [sessionId])
  useEffect(() => { loadArtifacts() }, [loadArtifacts])
  const running = snap?.state.running === true
  const prevRunning = useRef(running)
  useEffect(() => { if (prevRunning.current && !running) loadArtifacts(); prevRunning.current = running }, [running, loadArtifacts])
  // Explicit artifacts appear only after a tool result or turn end; refresh when
  // the model announces completion or a present tool succeeds.
  useEffect(() => {
    const items = snap?.items ?? []
    if (!items.length) return
    const t = setTimeout(loadArtifacts, 500)
    return () => clearTimeout(t)
  }, [snap?.items.length, snap?.items.at(-1)?.id, loadArtifacts])

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
    nearBottomRef.current = true; setNearBottom(true); setShowJump(false)
  }, [])
  useEffect(() => { if (nearBottomRef.current) scrollToBottom(false) }, [snap?.items, snap?.state.pending.length, drafts.length, scrollToBottom])
  const onScroll = () => {
    const el = scrollRef.current; if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 110
    nearBottomRef.current = near; setNearBottom(near); if (near) setShowJump(false)
  }
  useEffect(() => { if (!nearBottom && snap?.items.length) setShowJump(true) }, [snap?.items, nearBottom])
  useEffect(() => {
    if (!text.startsWith('/') || commands.length) return
    void getCommands(sessionId).then((r) => setCommands(r.items)).catch(() => setCommands([]))
  }, [text, commands.length, sessionId])
  const commandMatches = text.startsWith('/') && !text.includes(' ') ? commands.filter((c) => `/${c.name}`.startsWith(text.toLowerCase())).slice(0, 6) : []
  const refQuery = /(?:^|\s)@([^\s@]*)$/.exec(text)?.[1]
  useEffect(() => {
    if (refQuery === undefined) { if (refs.length) setRefs([]); return }
    const timer = window.setTimeout(() => { void getReferences(sessionId, refQuery).then((r) => setRefs(r.items.slice(0, 6))).catch(() => setRefs([])) }, 160)
    return () => window.clearTimeout(timer)
  }, [refQuery, sessionId])
  const insertReference = (path: string) => {
    // DSH file mentions persist as workspace-qualified @path / @"path with spaces" text.
    const root = session?.cwd ?? ''
    const sep = root.includes('\\') ? '\\' : '/'
    const absolute = root ? `${root.replace(/[\\/]+$/, '')}${sep}${path.replace(/[\\/]+/g, sep)}` : path
    const mention = /\s/.test(absolute) ? `@"${absolute}"` : `@${absolute}`
    setText((old) => { const next = old.replace(/(^|\s)@([^\s@]*)$/, (_, lead) => `${lead}${mention} `); textRef.current = next; return next })
  }

  const patchDraft = (key: string, patch: Partial<Draft>) => setDrafts((old) => old.map((d) => d.key === key ? { ...d, ...patch } : d))
  const startUpload = async (draft: Draft, signal?: AbortSignal) => {
    patchDraft(draft.key, { status: 'uploading', progress: 0, error: undefined })
    try {
      const staged = await uploadAttachment(sessionId, draft.file, (ratio) => patchDraft(draft.key, { progress: ratio }), signal)
      patchDraft(draft.key, { status: 'ready', receiptId: staged.receiptId, progress: 1, type: staged.type, previewUrl: staged.type === 'image' ? draft.previewUrl : undefined })
    } catch (e: any) {
      patchDraft(draft.key, { status: 'error', error: e.message || '上传失败' })
    }
  }
  const addFiles = (files: FileList | File[]) => {
    const next: Draft[] = Array.from(files).slice(0, 8).map((file) => {
      const type: Draft['type'] = /^image\/(png|jpeg|webp|gif)$/i.test(file.type) ? 'image' : 'file'
      return { key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, file, name: file.name || 'file', type, previewUrl: type === 'image' ? URL.createObjectURL(file) : undefined, status: 'uploading', progress: 0 }
    })
    setDrafts((old) => [...old, ...next].slice(0, 8))
    for (const d of next) void startUpload(d)
  }
  const removeDraft = (key: string) => setDrafts((old) => { const d = old.find((x) => x.key === key); if (d?.previewUrl) URL.revokeObjectURL(d.previewUrl); return old.filter((x) => x.key !== key) })
  const uploading = drafts.some((d) => d.status === 'uploading')
  const readyDrafts = drafts.filter((d) => d.status === 'ready' && d.receiptId)
  const optimizeDraft = async (voiceSource?: string) => {
    if (optimizing) { optimizeAbortRef.current?.abort(); return }
    const source = voiceSource ?? textRef.current
    if (!source.trim()) return
    setOptimizeError(''); setOptimizedDraft(null)
    const controller = new AbortController()
    optimizeAbortRef.current = controller
    setOptimizing(true)
    let timedOut = false
    const timer = window.setTimeout(() => { timedOut = true; controller.abort() }, 150_000)
    try {
      const result = await optimizePrompt(sessionId, source, controller.signal)
      if (optimizeAbortRef.current !== controller) return
      if (textRef.current !== source) { setOptimizeError('输入内容已修改，本次优化结果没有覆盖你的新草稿'); return }
      textRef.current = result.text
      setText(result.text)
      setOptimizedDraft({ original: source, optimized: result.text, model: result.model })
      setOptimizeError('')
      inputRef.current?.focus()
    } catch (e: any) {
      if (controller.signal.aborted) {
        if (timedOut) setOptimizeError('优化超时（150 秒），请缩短内容或稍后重试')
        return
      }
      setOptimizeError(e?.message || '提示词优化失败，请重试')
    } finally {
      clearTimeout(timer)
      if (optimizeAbortRef.current === controller) { optimizeAbortRef.current = null; setOptimizing(false) }
    }
  }
  const clearVoiceClock = () => {
    if (voiceClockRef.current !== undefined) window.clearInterval(voiceClockRef.current)
    voiceClockRef.current = undefined
  }
  const finishVoice = async () => {
    const recorder = voiceRecorderRef.current
    if (!recorder || voiceFinishingRef.current) return
    voiceFinishingRef.current = true
    clearVoiceClock()
    setVoiceElapsed(recorder.elapsedMs())
    setVoiceStage('transcribing')
    const controller = new AbortController()
    voiceAbortRef.current = controller
    let spoken = ''
    try {
      // Trim to the smaller of DSH's advertised duration/byte limits before
      // building base64, so mobile recordings never exceed Host intake.
      const { seconds, bytes } = voiceLimitRef.current
      const clippedSeconds = Math.max(0.05, Math.min(seconds, (bytes - 44) / 32000))
      const wav = await recorder.stop(clippedSeconds)
      voiceRecorderRef.current = null
      if (controller.signal.aborted) return
      const result = await transcribeVoice(wavBase64(wav), controller.signal)
      if (controller.signal.aborted) return
      spoken = result.text.trim()
      if (!spoken) { setVoiceError('没有识别到语音内容，请靠近麦克风后重试'); return }
      const combined = appendTranscript(textRef.current, spoken)
      textRef.current = combined
      setText(combined)
      setOptimizedDraft(null)
      setOptimizeError('')
      setVoiceError('')
      inputRef.current?.focus()
    } catch (error: any) {
      if (controller.signal.aborted || error?.code === 'voice/cancelled') setVoiceError('')
      else if (error instanceof VoiceCaptureError) setVoiceError(captureFailureText(error))
      else setVoiceError(error?.message || '语音识别失败，请重试；已识别的文字不会丢失')
    } finally {
      if (voiceRecorderRef.current) {
        const pending = voiceRecorderRef.current
        voiceRecorderRef.current = null
        void pending.dispose()
      }
      if (voiceAbortRef.current === controller) voiceAbortRef.current = null
      clearVoiceClock()
      voiceFinishingRef.current = false
      setVoiceStage('idle')
      setVoiceElapsed(0)
    }
    // A failed organiser never discards the raw transcript already in the box.
    if (spoken && !controller.signal.aborted) await optimizeDraft(textRef.current)
  }
  voiceFinishRef.current = () => { void finishVoice() }
  const tapVoice = async () => {
    if (voiceStage === 'starting') return
    if (voiceStage === 'recording') { void finishVoice(); return }
    if (voiceStage === 'transcribing') { voiceAbortRef.current?.abort(); return }
    if (voiceStage !== 'idle' || sending || uploading) return
    setVoiceError('')
    // Starting dictation replaces any pending optimisation of the old draft.
    optimizeAbortRef.current?.abort()
    setOptimizedDraft(null)
    setOptimizeError('')
    let status: VoiceStatusDto | null = null
    try { status = await getVoiceStatus() } catch { /* handled below */ }
    if (!status) { setVoiceError('无法确认电脑端语音输入状态，请检查连接后重试'); return }
    setVoiceStatus(status)
    if (!status.enabled) { setVoiceError('电脑端当前未开启语音输入'); return }
    if (!status.ready) { setVoiceError(voiceNotReadyText(status)); return }
    setVoiceStage('starting')
    voiceFinishingRef.current = false
    const recorder = new VoiceRecorder()
    voiceRecorderRef.current = recorder
    try {
      await recorder.start((error) => {
        if (voiceRecorderRef.current !== recorder) return
        voiceRecorderRef.current = null
        clearVoiceClock()
        setVoiceStage('idle')
        setVoiceElapsed(0)
        const message = captureFailureText(error)
        if (message) setVoiceError(message)
      })
      if (voiceRecorderRef.current !== recorder) { await recorder.dispose(); return }
      const duration = Math.max(1, Math.min(300, status.maxDurationSeconds))
      voiceLimitRef.current = { seconds: duration, bytes: Math.max(32048, status.maxAudioBytes) }
      setVoiceElapsed(0)
      setVoiceStage('recording')
      voiceClockRef.current = window.setInterval(() => {
        if (voiceRecorderRef.current === recorder) setVoiceElapsed(recorder.elapsedMs())
      }, 250)
      window.setTimeout(() => {
        if (voiceRecorderRef.current === recorder) voiceFinishRef.current()
      }, duration * 1000)
    } catch (error) {
      if (voiceRecorderRef.current === recorder) voiceRecorderRef.current = null
      await recorder.dispose()
      clearVoiceClock()
      setVoiceStage('idle')
      setVoiceElapsed(0)
      const message = error instanceof VoiceCaptureError ? captureFailureText(error) : '无法启动麦克风录音，请重试'
      if (message) setVoiceError(message)
    }
  }
  const undoOptimizeDraft = () => {
    if (!optimizedDraft) return
    optimizeAbortRef.current?.abort()
    const original = optimizedDraft.original
    textRef.current = original
    setText(original)
    setOptimizedDraft(null)
    setOptimizeError('')
    inputRef.current?.focus()
  }
  const send = async () => {
    const value = text.trim()
    if (voiceStage !== 'idle' || (!value && !readyDrafts.length) || sending || uploading || drafts.some((d) => d.status === 'error')) return
    optimizeAbortRef.current?.abort()
    setOptimizedDraft(null); setOptimizeError('')
    setSending(true); setSendError('')
    try {
      const sendMode = running ? mode : 'queue'
      if (value.startsWith('/')) {
        const result = await executeCommand(sessionId, value, readyDrafts.map((d) => d.receiptId!))
        if (result.result?.kind === 'error') setSendError(result.result.text || '命令执行失败')
        else setCommandNotice(result.result?.text || '')
      } else {
        await sendPrompt(sessionId, value, sendMode, readyDrafts.map((d) => d.receiptId!))
      }
      // A newly accepted prompt opens the next turn: prior-turn CHANGES must
      // disappear immediately and can never be painted onto the new draft.
      setArtifacts([])
      textRef.current = ''
      setText(''); if (inputRef.current) inputRef.current.style.height = 'auto'
      for (const d of drafts) if (d.previewUrl) URL.revokeObjectURL(d.previewUrl)
      setDrafts([])
      if (fileInputRef.current) fileInputRef.current.value = ''
      setTimeout(() => scrollToBottom(), 50)
    } catch (e: any) { setSendError(e.message || '消息发送失败') }
    finally { setSending(false); inputRef.current?.focus() }
  }
  const stop = async () => { try { await cancelTurn(sessionId) } catch (e: any) { setSendError(e.message) } }
  const doRename = async () => { const next = window.prompt('重命名会话', title); if (!next?.trim() || next.trim() === title) return; try { await renameSession(sessionId, next.trim()); setSnap((s) => s ? { ...s, title: next.trim() } : s) } catch (e: any) { setSendError(e.message) } }
  const doFork = async () => { try { const r = await forkSession(sessionId); setMenuOpen(false); onOpenSession(r.sessionId) } catch (e: any) { setSendError(e.message) } }
  const pending = (snap?.state.pending ?? []).filter((p) => !answeredIds.has(p.id))
  const state = snap?.state
  const visibleArtifacts = artifactsForLatestTurn(artifacts, snap?.items ?? [])
  const timelineSegments = groupTimelineItems(snap?.items ?? [])
  const loadOlderHistory = async () => {
    if (!snap || historyLoading || !snap.hasMore || snap.oldestSeq === undefined) return
    setHistoryLoading(true); setHistoryError('')
    const el = scrollRef.current
    const previousHeight = el?.scrollHeight ?? 0
    const previousTop = el?.scrollTop ?? 0
    // Programmatic anchor restoration must be instant and must not be adjusted
    // a second time by the browser's own scroll anchoring during prepend.
    if (el) { el.style.scrollBehavior = 'auto'; el.style.overflowAnchor = 'none' }
    try {
      const page = await getHistory(sessionId, snap.oldestSeq, 80)
      setSnap((current) => current ? prependHistory(current, page) : current)
      // Keep the reader's current message anchored while older rows mount above it.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const view = scrollRef.current
        if (!view) return
        view.scrollTop = previousTop + Math.max(0, view.scrollHeight - previousHeight)
        nearBottomRef.current = false; setNearBottom(false); setShowJump(true)
      }))
    } catch (e: any) { setHistoryError(e?.message || '加载更早记录失败，请重试') }
    finally { setHistoryLoading(false) }
  }
  const openConversationLink = useCallback((href: string) => {
    const seq = ++linkPreviewSeq.current
    setLinkPreview({ href, loading: true })
    void resolveConversationLink(sessionId, href).then((r) => {
      if (linkPreviewSeq.current === seq) setLinkPreview({ href, loading: false, target: r.target })
    }).catch((e: any) => {
      if (linkPreviewSeq.current === seq) setLinkPreview({ href, loading: false, error: e?.message || '链接目标无法读取' })
    })
  }, [sessionId])
  const closeConversationLink = useCallback(() => { linkPreviewSeq.current += 1; setLinkPreview(null) }, [])

  return (
    <div className="chat-screen">
      <header className="chat-header">
        <button type="button" className="icon-btn" onClick={onBack} aria-label="返回会话列表"><ArrowLeft size={21} /></button>
        <div className="chat-title"><strong>{title}</strong><span><i className={`conn-dot ${connection}`} />{connection === 'open' ? (running ? '正在工作' : '已连接') : connection === 'retrying' ? '重新连接中…' : '连接中…'}</span></div>
        <button type="button" className="icon-btn files-launch" onClick={() => setFilesOpen(true)} aria-label="浏览当前工作区文件" title="只读浏览与预览工作区文件"><FolderOpen size={17} /><span>文件</span></button>
        <button type="button" className="icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="会话操作"><MoreHorizontal size={21} /></button>
        {menuOpen ? <><div className="menu-scrim" onClick={() => setMenuOpen(false)} /><div className="header-menu"><button type="button" onClick={doRename}><Pencil size={15} />重命名</button><button type="button" onClick={doFork}><GitBranch size={15} />从此处分出分支</button><button type="button" onClick={() => { setMenuOpen(false); setFilesOpen(true) }}><FolderOpen size={15} />工作区文件</button><button type="button" onClick={() => { setMenuOpen(false); loadArtifacts(); const first = artifacts[0]; if (first) setViewArtifact(first.id); else if (!artifacts.length) alert('这个会话还没有可预览的交付物或改动'); }}><FileText size={15} />查看产物</button><button type="button" onClick={() => { setMenuOpen(false); setContextOpen(true) }}><Target size={15} />目标、待办与用量</button><button type="button" onClick={() => { setMenuOpen(false); setTasksOpen(true) }}><ListTodo size={15} />后台任务与子代理</button><button type="button" onClick={toggleTheme}>{dark ? <Sun size={15} /> : <Moon size={15} />}{dark ? '浅色外观' : '深色外观'}</button></div></> : null}
      </header>
      {parentSession ? <button type="button" className="parent-crumb" onClick={() => onOpenSession(parentSession.id)}><GitBranch size={13} /><span>属于主会话</span><strong>{parentSession.title || '新会话'}</strong></button> : null}
      {childSessions.length ? <section className={`subsessions ${childrenOpen ? 'open' : ''}`}>
        <button type="button" className="subsessions-head" onClick={() => setChildrenOpen((v) => !v)} aria-expanded={childrenOpen}>
          <GitBranch size={15} /><strong>子会话</strong><span className="subsessions-count">{childSessions.length}</span>
          <small>{childSessions.filter((c) => c.running || c.phase === 'running').length ? `${childSessions.filter((c) => c.running || c.phase === 'running').length} 个运行中` : '仅在此处列出'}</small>
          <ChevronDown size={16} className="ws-chevron" />
        </button>
        {childrenOpen ? <div className="subsessions-list">{childSessions.map((c) => {
          const cr = c.running || c.phase === 'running'
          return <button type="button" key={c.id} className={`subsession-row ${cr ? 'running' : ''}`} onClick={() => onOpenSession(c.id)}>
            <span className={`subsession-glyph ${cr ? 'running' : ''}`}>{cr ? <span className="typing-dots"><i /><i /><i /></span> : <GitBranch size={14} />}</span>
            <span className="subsession-copy"><strong>{c.title && c.title !== '新会话' ? c.title : c.origin === 'subagent' ? '子代理任务' : '子会话'}</strong><small>{cr ? '运行中' : '空闲'} · {ago(c.updatedAt)}</small></span>
            <ChevronDown size={15} className="session-chevron" />
          </button>
        })}</div> : null}
      </section> : null}
      {state?.goal?.text || state?.planMode || state?.todos?.length ? <div className="context-rail">
        {state.planMode ? <button type="button" onClick={() => setContextOpen(true)} className="context-chip plan"><Sparkles size={13} />计划模式</button> : null}
        {state.goal?.text ? <button type="button" onClick={() => setContextOpen(true)} className="context-chip goal"><Target size={13} />{state.goal.text}</button> : null}
        {state.todos?.length ? <button type="button" onClick={() => setContextOpen(true)} className="context-chip todo"><ListTodo size={13} />{state.todos.filter((t) => t.status === 'completed').length}/{state.todos.length} 待办</button> : null}
      </div> : null}
      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
        {!snap ? <div className="chat-loading"><LoaderCircle className="spin" size={22} /><span>正在打开会话…</span></div> : snap.items.length === 0 && !running ? (
          <div className="chat-empty"><div className="empty-spark"><Sparkles size={24} /></div><span className="eyebrow">Ready when you are</span><h2>接下来做点什么？</h2><p>在下方输入消息。智能体的回复、工具调用和需要你确认的步骤都会实时出现在这里。</p></div>
        ) : <div className="timeline">{(snap.hasMore || historyError) ? <div className={`history-gate ${historyError ? 'has-error' : ''}`}>
          {historyError ? <><span><CircleAlert size={14} />{historyError}</span><button type="button" onClick={() => void loadOlderHistory()} disabled={historyLoading}>{historyLoading ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={13} />}重试</button></> : <button type="button" className="history-more" onClick={() => void loadOlderHistory()} disabled={historyLoading}>{historyLoading ? <LoaderCircle className="spin" size={15} /> : <Clock3 size={15} />}<span><strong>{historyLoading ? '正在加载更早记录…' : '加载更早的会话记录'}</strong><small>完整对话较长，当前先显示最近部分</small></span></button>}
        </div> : null}{timelineSegments.map((segment, index) => segment.kind === 'process'
            ? <ProcessGroup key={segment.items[0]!.id} items={segment.items} running={running} isLast={index === timelineSegments.length - 1} onOpenLink={openConversationLink} />
            : <TimelineRow key={segment.item.id} item={segment.item} onOpenLink={openConversationLink} />)}{running && timelineSegments.at(-1)?.kind !== 'process' ? <div className="working-indicator"><span className="typing-dots"><i /><i /><i /></span><span>DeepSeek 正在处理…</span></div> : null}{visibleArtifacts.length > 0 ? <ArtifactCards items={visibleArtifacts} onOpen={setViewArtifact} /> : null}{streamError ? <div className="stream-warning"><CircleAlert size={15} />{streamError}</div> : null}<div className="scroll-tail" /></div>}
      </div>
      {showJump ? <button type="button" className="jump-bottom" onClick={() => scrollToBottom()}><ArrowDown size={17} />{running ? '回到最新' : '回到底部'}</button> : null}
      {(pending.length > 0 || state?.queue?.length || sendError) ? <div className="composer-before">
        {sendError ? <div className="inline-error pill"><CircleAlert size={14} /><span>{sendError}</span><button type="button" onClick={() => setSendError('')} aria-label="关闭"><X size={13} /></button></div> : null}
        {pending[0] ? <InteractionCard key={pending[0].id} sessionId={sessionId} item={pending[0]} onAnswered={(id) => { setAnsweredIds((old) => new Set(old).add(id)); setSendError(''); setTimeout(() => scrollToBottom(), 30) }} onError={(m) => setSendError(m)} /> : null}
        {state?.queue?.length && !pending.length ? <div className="queue-strip"><div className="queue-head"><Clock3 size={14} /><span>{running ? '队列中 · 等待发送' : '待处理消息'}</span></div>{state.queue.map((q) => <div className="queue-item" key={q.id}><span>{q.text}</span><div>{running ? <button type="button" title="插到当前步骤之后" onClick={async () => { try { await updateQueue(sessionId, q.id, 'steer') } catch (e: any) { setSendError(e.message) } }}><SendHorizontal size={14} /></button> : null}<button type="button" title="移除" onClick={async () => { try { await updateQueue(sessionId, q.id, 'remove') } catch (e: any) { setSendError(e.message) } }}><Trash2 size={14} /></button></div></div>)}</div> : null}
      </div> : null}
      <footer className="composer-wrap">
        <div className={`composer ${running ? 'is-running' : ''}`}>
          {commandMatches.length ? <div className="command-pop">{commandMatches.map((c) => <button type="button" key={c.name} onClick={() => { optimizeAbortRef.current?.abort(); const commandDraft = `/${c.name} `; textRef.current = commandDraft; setText(commandDraft); inputRef.current?.focus() }}><code>/{c.name}</code><span>{c.description || c.inputHint || ''}</span></button>)}</div> : null}
          {refs.length && refQuery !== undefined ? <div className="command-pop ref-pop">{refs.map((r) => <button type="button" key={r.path} onClick={() => { insertReference(r.path); inputRef.current?.focus() }}><code>@{r.path}</code><span>{r.kind === 'directory' ? '目录' : '文件引用'}</span></button>)}</div> : null}
          {commandNotice ? <div className="command-notice"><CheckCircle2 size={14} /><span>{commandNotice}</span><button type="button" onClick={() => setCommandNotice('')} aria-label="关闭命令结果"><X size={13} /></button></div> : null}
          {drafts.length ? <div className="draft-rail">{drafts.map((d) => <div key={d.key} className={`draft-chip ${d.status}`}>
            {d.type === 'image' && d.previewUrl ? <span className="draft-thumb"><img src={d.previewUrl} alt="" /></span> : <span className="draft-file-glyph">{fileGlyph(d.name)}</span>}
            <span className="draft-info"><strong>{d.name}</strong><small>{d.status === 'uploading' ? `上传中 ${Math.round(d.progress * 100)}%` : d.status === 'error' ? d.error : `${Math.max(1, Math.round(d.file.size / 1024))} KB · 已就绪`}</small>{d.status === 'uploading' ? <i className="upload-bar"><b style={{ width: `${Math.max(4, Math.round(d.progress * 100))}%` }} /></i> : null}</span>
            {d.status === 'error' ? <button type="button" className="draft-retry" onClick={() => void startUpload(d)} title="重试上传"><RefreshCw size={13} /></button> : null}
            <button type="button" className="draft-remove" onClick={() => removeDraft(d.key)} aria-label={`移除 ${d.name}`}><X size={13} /></button>
          </div>)}</div> : null}
          <textarea ref={inputRef} value={text} rows={1} onChange={(e) => { const nextDraft = e.target.value; textRef.current = nextDraft; setText(nextDraft); if (optimizing) optimizeAbortRef.current?.abort() }} onKeyDown={(e) => { if (isComposerSubmitKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing })) { e.preventDefault(); void send() } }} placeholder={running ? '补充要求，或排入下一条消息…' : '给智能体发消息…'} aria-label="消息输入框" />
          {optimizedDraft || optimizeError ? <div className={`optimize-feedback ${optimizeError ? 'error' : 'success'}`} role="status" aria-live="polite">
            {optimizeError ? <><CircleAlert size={14} /><span>{optimizeError}</span><button type="button" onClick={() => setOptimizeError('')} aria-label="关闭优化错误提示"><X size={13} /></button></> : <><Sparkles size={14} /><span>已优化为更清晰的提示词，尚未发送</span><button type="button" className="optimize-undo" onClick={undoOptimizeDraft}>撤销</button></>}
          </div> : null}
          {voiceStage !== 'idle' ? <div className={`voice-status ${voiceStage}`} role="status" aria-live="polite">
            {voiceStage === 'recording' ? <span className="voice-pulse" aria-hidden="true" /> : <LoaderCircle size={14} className="spin" />}
            <span>{voiceStage === 'starting' ? '正在请求麦克风权限…' : voiceStage === 'recording' ? `正在聆听 ${formatRecordingTime(voiceElapsed)}` : '正在识别语音…'}</span>
            {voiceStage === 'recording' ? <span className="voice-wave" aria-hidden="true"><i /><i /><i /><i /></span> : null}
            <button type="button" className="voice-status-action" onClick={() => { if (voiceStage === 'recording') void finishVoice(); else if (voiceStage === 'transcribing') voiceAbortRef.current?.abort() }} disabled={voiceStage === 'starting'}>{voiceStage === 'recording' ? '完成并识别' : voiceStage === 'transcribing' ? '取消' : ''}</button>
          </div> : null}
          {voiceError ? <div className="voice-status error" role="alert">
            <CircleAlert size={14} /><span>{voiceError}</span><button type="button" onClick={() => setVoiceError('')} aria-label="关闭语音提示"><X size={13} /></button>
          </div> : null}
          <div className="composer-toolbar">
            <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => { if (e.target.files?.length) { addFiles(e.target.files); e.target.value = '' } }} aria-label="选择图片或文件" />
            <button type="button" className="tool-chip" onClick={() => fileInputRef.current?.click()} aria-label="添加图片或文件" title="添加图片或文件" disabled={drafts.length >= 8}><Paperclip size={17} /></button>
            <button type="button" className="tool-chip model" onClick={() => setModelOpen(true)}><span className="model-spark">✦</span><span>{shortModel(state?.model)}</span><ChevronDown size={13} /></button>
            {running ? <button type="button" className="mode-toggle" onClick={() => setMode((m) => m === 'queue' ? 'steer' : 'queue')} title="切换发送方式">{mode === 'queue' ? '排队' : '插话'}</button> : null}
            <button type="button" className={`optimize-btn ${optimizing ? 'is-running' : ''}`} onClick={() => void optimizeDraft()} disabled={voiceStage !== 'idle' || (!optimizing && (!text.trim() || sending))} aria-label={optimizing ? '正在优化提示词，点击取消' : '优化输入框中的提示词'} aria-busy={optimizing ? 'true' : 'false'} title={optimizing ? '点击取消优化' : voiceStage !== 'idle' ? '请先结束语音输入' : !text.trim() ? '先输入需要优化的提示词' : '用当前会话模型优化输入内容（只改写草稿，不会发送消息；会调用模型）'}>
              {optimizing ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}<span>{optimizing ? '优化中' : '优化'}</span>
            </button>
            <span className="toolbar-space" />
            {voiceStatus?.enabled ? <button type="button" className={`tool-chip voice-btn ${voiceStage === 'recording' ? 'is-recording' : ''} ${voiceStage === 'transcribing' ? 'is-transcribing' : ''} ${voiceStatus.ready ? '' : 'is-unready'}`} onClick={() => void tapVoice()} disabled={sending || uploading} aria-label={voiceStage === 'recording' ? '结束语音输入并识别' : voiceStage === 'transcribing' ? '取消语音识别' : voiceStage === 'starting' ? '正在请求麦克风权限' : voiceStatus.ready ? '语音输入，识别后自动优化' : '检查电脑端语音输入状态'} aria-pressed={voiceStage === 'recording'} title={voiceStage === 'recording' ? '点击完成并识别（随后自动优化）' : voiceStage === 'transcribing' ? '点击取消识别' : voiceStatus.ready ? '语音输入：结束后自动整理并填入输入框' : '电脑端已开启语音输入，点击查看状态'}>
              {voiceStage === 'starting' || voiceStage === 'transcribing' ? <LoaderCircle size={17} className="spin" /> : voiceStage === 'recording' ? <Square size={13} fill="currentColor" /> : <Mic size={17} />}
            </button> : null}
            <button type="button" className={`send-btn ${composerPrimaryAction(running) === 'stop' ? 'is-stop' : ''}`} disabled={!running && (voiceStage !== 'idle' || (!text.trim() && !readyDrafts.length) || sending || uploading || drafts.some((d) => d.status === 'error'))} onClick={() => { if (composerPrimaryAction(running) === 'stop') void stop(); else void send() }} aria-label={running ? '终止当前运行' : '发送'} title={running ? '终止当前运行' : '发送（Enter）'} aria-pressed={running || undefined}>
              {running ? <Square size={13} fill="currentColor" aria-hidden="true" /> : sending ? <LoaderCircle className="spin" size={18} aria-hidden="true" /> : <ArrowUp size={19} strokeWidth={2.3} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div className="composer-caption"><span>{running ? (mode === 'queue' ? '当前任务完成后发送' : '在当前步骤之后插话') : '回复由 DeepSeek Harness 生成，请检查关键结果'}</span><span>{state?.usage?.outputTokens ? `${state.usage.outputTokens} tok` : ''}</span></div>
      </footer>
      {modelOpen ? <ModelSheet sessionId={sessionId} current={state?.model} onClose={() => setModelOpen(false)} onSelected={(selected) => { setSnap((s) => s ? { ...s, state: { ...s.state, model: selected } } : s); setModelOpen(false) }} /> : null}
      {viewArtifact ? <ArtifactViewer artifactId={viewArtifact} onClose={() => setViewArtifact(null)} /> : null}
      {linkPreview ? <LinkPreviewSheet state={linkPreview} sessionId={sessionId} onClose={closeConversationLink} /> : null}
      {tasksOpen ? <TasksSheet sessionId={sessionId} onClose={() => setTasksOpen(false)} /> : null}
      {contextOpen ? <ContextSheet sessionId={sessionId} state={state} onClose={() => setContextOpen(false)} /> : null}
      {filesOpen ? <WorkspaceFilesPanel sessionId={sessionId} workspaceName={session?.workspaceName || basename(session?.cwd || '') || undefined} onClose={() => setFilesOpen(false)} /> : null}
    </div>
  )
}

function ContextSheet({ sessionId, state, onClose }: { sessionId: string; state?: TimelineStateDto; onClose(): void }) {
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const run = async (line: string, clearDraft = false) => {
    if (busy) return
    setBusy(line); setError(''); setNotice('')
    try {
      const r = await executeCommand(sessionId, line)
      if (r.result?.kind === 'error') setError(r.result.text || '命令执行失败')
      else { setNotice(r.result?.text || '已执行，状态将在会话流中更新'); if (clearDraft) setDraft('') }
    } catch (e: any) { setError(e.message || '命令执行失败') } finally { setBusy('') }
  }
  const goal = state?.goal
  const todos = state?.todos ?? []
  const usage = state?.usage
  const todoLabel: Record<string, string> = { completed: '已完成', in_progress: '进行中', pending: '待开始', cancelled: '已取消' }
  return <div className="sheet-backdrop" onClick={onClose}><div className="bottom-sheet context-sheet" onClick={(e) => e.stopPropagation()}>
    <div className="sheet-top"><div className="sheet-handle" /><div className="sheet-head"><div><span className="eyebrow">Session context</span><h2>目标、待办与用量</h2></div><button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={19} /></button></div></div><div className="sheet-body">
    {error ? <div className="inline-error pill"><CircleAlert size={14} /><span>{error}</span></div> : null}
    {notice ? <div className="command-notice"><CheckCircle2 size={14} /><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="关闭"><X size={13} /></button></div> : null}
    <div className="ctx-section-head"><Target size={15} /><strong>长期目标</strong>{goal?.status ? <span className={`goal-status ${goal.status}`}>{goal.active ? '进行中' : goal.status === 'paused' ? '已暂停' : goal.status === 'completed' ? '已完成' : goal.status}</span> : state?.planMode ? <span className="plan-status"><Sparkles size={11} />计划模式</span> : null}</div>
    {goal?.text ? <div className="goal-card"><p>{goal.text}</p><div className="goal-actions">{goal.active ? <button type="button" disabled={Boolean(busy)} onClick={() => void run('/goal pause')}><Clock3 size={13} />{busy === '/goal pause' ? '处理中…' : '暂停目标'}</button> : <button type="button" disabled={Boolean(busy)} onClick={() => void run('/goal resume')}><RefreshCw size={13} />{busy === '/goal resume' ? '处理中…' : '恢复目标'}</button>}<button type="button" className="goal-clear" disabled={Boolean(busy)} onClick={() => void run('/goal clear')}><Trash2 size={13} />清除目标</button></div></div> : <div className="goal-empty"><p>还没有设置长期目标。写下要持续完成的事情，DSH 会在多轮中围绕它推进。</p><form className="goal-form" onSubmit={(e) => { e.preventDefault(); const value = draft.trim(); if (value) void run(`/goal ${value}`, true) }}><input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="例如：完成移动端插件验收并整理交付报告" aria-label="长期目标内容" /><button type="submit" disabled={!draft.trim() || Boolean(busy)}><Target size={14} />设定目标</button></form></div>}
    <div className="ctx-section-head"><ListTodo size={15} /><strong>当前待办</strong><span>{todos.filter((t) => t.status === 'completed').length}/{todos.length}</span></div>
    {todos.length ? <div className="todo-list">{todos.map((t) => <div className={`todo-row ${t.status}`} key={t.id}><span className="todo-mark">{t.status === 'completed' ? <Check size={12} /> : t.status === 'in_progress' ? <LoaderCircle size={12} className="spin" /> : t.status === 'cancelled' ? <X size={12} /> : null}</span><span>{t.content}</span><em>{todoLabel[t.status] ?? t.status}</em></div>)}</div> : <div className="task-empty">这个会话还没有待办。智能体开始拆解任务后，清单会实时显示在这里。</div>}
    <div className="ctx-section-head"><Sparkles size={15} /><strong>上下文用量</strong></div>
    {usage && (usage.inputTokens || usage.outputTokens || usage.contextTokens) ? <div className="usage-grid"><div><span>输入</span><strong>{usage.inputTokens?.toLocaleString() ?? '0'}</strong></div><div><span>输出</span><strong>{usage.outputTokens?.toLocaleString() ?? '0'}</strong></div><div><span>缓存读取</span><strong>{usage.cacheReadTokens?.toLocaleString() ?? '–'}</strong></div><div><span>上下文</span><strong>{usage.percent !== undefined ? `${usage.percent}%` : '–'}</strong></div>{usage.contextWindow ? <div className="usage-bar"><i style={{ width: `${Math.min(100, usage.percent ?? 0)}%` }} /></div> : null}</div> : <div className="task-empty">本会话尚未产生可显示的 token 统计。</div>}
    <p className="sheet-note">目标和待办由 DSH 会话投影实时更新。此处操作使用与输入框相同的斜杠命令，不直接改写宿主状态。</p>
  </div></div></div>
}

function linkFileName(href: string): string {
  let raw = href
  try { raw = decodeURIComponent(raw) } catch { /* keep raw */ }
  raw = raw.replace(/^file:\/\//i, '').replace(/[?#].*$/, '').replace(/\\/g, '/')
  const parts = raw.split('/').filter(Boolean)
  return parts.at(-1) || '链接预览'
}

/** Conversation-local link preview: a pinned bottom sheet, never a full-screen takeover. */
function LinkPreviewSheet({ state, sessionId, onClose }: { state: LinkPreviewState; sessionId: string; onClose(): void }) {
  const title = state.target?.name || linkFileName(state.href)
  return <div className="sheet-backdrop link-preview-backdrop" onClick={onClose}>
    <div className="bottom-sheet link-preview-sheet" role="dialog" aria-modal="true" aria-label={`链接预览：${title}`} onClick={(e) => e.stopPropagation()}>
      <div className="sheet-top"><div className="sheet-handle" /><div className="sheet-head"><div><span className="eyebrow">Link preview</span><h2>{title}</h2></div><button type="button" className="icon-btn" onClick={onClose} aria-label="关闭链接预览"><X size={19} /></button></div></div>
      <div className="sheet-body link-preview-body">
        {state.loading ? <div className="viewer-loading"><LoaderCircle className="spin" size={24} /><span>正在打开链接…</span></div>
          : state.error ? <div className="viewer-error"><div className="viewer-error-icon"><CircleAlert size={22} /></div><strong>无法预览这个链接</strong><p>{state.error}</p><button type="button" className="ghost-btn" onClick={onClose}>知道了</button></div>
            : state.target ? <WorkspaceFilePreview embedded sessionId={sessionId} path={state.target.path} onBack={onClose} /> : null}
      </div>
    </div>
  </div>
}

function TasksSheet({ sessionId, onClose }: { sessionId: string; onClose(): void }) {
  const [jobs, setJobs] = useState<any[]>([])
  const [subagents, setSubagents] = useState<Record<string, unknown>[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    try {
      const [j, s] = await Promise.all([getJobs(sessionId), getSubagents(sessionId)])
      setJobs(j.items); setSubagents(s.items); setError('')
    } catch (e: any) { setError(e.message || '读取任务失败') } finally { setLoading(false) }
  }, [sessionId])
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 2500); return () => window.clearInterval(timer) }, [load])
  const openJob = useCallback(async (id: string) => {
    setSelected(id); setOutput(''); setError('')
    try {
      let text = '', from = 0
      for (let i = 0; i < 8; i++) {
        const r = await getJobOutput(sessionId, id, from)
        text += r.chunks.map((c) => c.text).join('')
        if (r.next <= from) break
        from = r.next
        if (r.chunks.length === 0) break
      }
      setOutput(text || '（暂无输出）')
    } catch (e: any) { setError(e.message || '读取输出失败') }
  }, [sessionId])
  const statusLabel: Record<string, string> = { running: '运行中', stopping: '停止中', completed: '已完成', killed: '已停止', failed: '失败' }
  return <div className="sheet-backdrop" onClick={onClose}><div className="bottom-sheet tasks-sheet" onClick={(e) => e.stopPropagation()}>
    <div className="sheet-top"><div className="sheet-handle" /><div className="sheet-head"><div><span className="eyebrow">Background work</span><h2>后台任务与子代理</h2></div><button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={19} /></button></div></div><div className="sheet-body">
    {error ? <div className="inline-error"><CircleAlert size={14} />{error}</div> : null}
    {loading ? <div className="sheet-loading"><LoaderCircle className="spin" size={18} />正在读取…</div> : <>
      <div className="task-section-title">后台任务 <span>{jobs.length}</span></div>
      {jobs.length === 0 ? <div className="task-empty">这个会话目前没有后台任务。</div> : jobs.map((j) => <div className={`job-row ${selected === j.id ? 'selected' : ''}`} key={j.id}>
        <button type="button" className="job-main" onClick={() => void openJob(j.id)}><span className={`job-dot ${j.status}`} /><div><strong>{j.label || j.kind}</strong><small>{j.progress || j.detail || `${j.kind} · ${ago(j.startedAt)}`}{j.exitCode !== undefined ? ` · exit ${j.exitCode}` : ''}</small></div><em>{statusLabel[j.status] || j.status}</em></button>
        {j.status === 'running' || j.status === 'stopping' ? <button type="button" className="job-stop" title="停止任务" onClick={async () => { try { await killJob(sessionId, j.id); await load() } catch (e: any) { setError(e.message || '停止失败') } }}><Square size={13} fill="currentColor" /></button> : null}
      </div>)}
      {selected ? <div className="job-output"><div className="job-output-head"><span>输出 · {selected}</span><button type="button" onClick={() => void openJob(selected)}><RefreshCw size={13} />刷新</button></div><pre>{output}</pre></div> : null}
      <div className="task-section-title">子代理 <span>{subagents.length}</span></div>
      {subagents.length === 0 ? <div className="task-empty">暂无子代理活动。后续子代理继续对话与打断将作为独立扩展接入。</div> : <div className="subagent-list">{subagents.map((s, i) => <div className="subagent-card" key={String(s.id ?? s.sessionId ?? i)}><RobotIcon /><strong>{String(s.label ?? s.name ?? s.id ?? `子代理 ${i + 1}`)}</strong><small>{[s.name && s.label ? String(s.name) : '', s.mode === 'continuable' ? '可继续' : s.mode ? String(s.mode) : s.status ?? s.state ?? s.kind ?? '', s.task ? String(s.task) : ''].filter(Boolean).join(' · ')}</small></div>)}</div>}
    </>}
  </div></div></div>
}

function RobotIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 3v4M8 12h.01M16 12h.01M9 16h6"/></svg> }

function shortModel(model?: ModelSelectionDto): string {
  if (!model) return '选择模型'
  return model.model.replace(/^deepseek-/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 18)
}

function ImageGallery({ images, compact = false }: { images: TimelineImageDto[]; compact?: boolean }) {
  const [failed, setFailed] = useState<Set<string>>(new Set())
  const [zoom, setZoom] = useState<TimelineImageDto | null>(null)
  useEffect(() => {
    if (!zoom) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setZoom(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoom])
  if (!images.length) return null
  return <>
    <div className={`msg-images ${compact ? 'compact' : ''} count-${Math.min(images.length, 4)}`}>
      {images.map((img, i) => {
        const key = `${img.attachmentId}:${i}`; const url = timelineImageUrl(img); const broken = failed.has(key)
        return <button type="button" key={key} className={`msg-image ${broken ? 'is-broken' : ''}`} disabled={broken} onClick={() => setZoom(img)} aria-label={`查看图片 ${img.name || i + 1}${img.width && img.height ? `，${img.width}×${img.height}` : ''}`}>
          {broken ? <span><CircleAlert size={18} />图片无法加载</span> : <img src={url} alt={img.name || `图片 ${i + 1}`} width={img.width} height={img.height} loading="lazy" decoding="async" onError={() => setFailed((old) => new Set(old).add(key))} />}
        </button>
      })}
    </div>
    {zoom ? createPortal(
      <div className="image-lightbox" role="dialog" aria-modal="true" aria-label={zoom.name || '图片预览'} onClick={() => setZoom(null)}>
        <div className="image-lightbox-bar"><span>{zoom.name || '图片'}{zoom.width && zoom.height ? ` · ${zoom.width}×${zoom.height}` : ''}</span><div><a href={timelineImageUrl(zoom)} download={zoom.name || `image-${zoom.attachmentId.slice(0, 8)}`} onClick={(e) => e.stopPropagation()} aria-label="下载图片">原图</a><button type="button" onClick={() => setZoom(null)} aria-label="关闭图片预览"><X size={21} /></button></div></div>
        <div className="image-lightbox-body"><img src={timelineImageUrl(zoom)} alt={zoom.name || '图片预览'} onClick={(e) => e.stopPropagation()} /></div>
      </div>, document.body) : null}
  </>
}

/**
 * PC parity for process cards: streaming reasoning opens while active, then
 * collapses when the step settles. A tool a user expanded during execution
 * also folds automatically on success/error/cancel; already-finished history
 * stays closed until the user chooses to inspect it.
 */
function ProcessCard({ className, active, openWhileActive = false, children }: { className: string; active: boolean; openWhileActive?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(openWhileActive && active)
  const wasActive = useRef(active)
  useEffect(() => {
    if (wasActive.current === active) return
    wasActive.current = active
    if (!active) setOpen(false)
    else if (openWhileActive) setOpen(true)
  }, [active, openWhileActive])
  return <details className={className} open={open} onToggle={(e) => { const next = e.currentTarget.open; setOpen((previous) => previous === next ? previous : next) }}>{children}</details>
}

/** One collapsible run of consecutive thinking/tool steps. */
function ProcessGroup({ items, running, isLast, onOpenLink }: { items: TimelineItemDto[]; running: boolean; isLast: boolean; onOpenLink?: (href: string) => void }) {
  const active = processGroupActive(items, running, isLast)
  const [open, setOpen] = useState(active)
  const wasActive = useRef(active)
  useEffect(() => {
    if (wasActive.current === active) return
    wasActive.current = active
    setOpen(active)
  }, [active])
  return <section className={`process-group ${active ? 'active' : 'done'} ${open ? 'open' : ''}`}>
    <button type="button" className="process-group-head" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
      {active ? <LoaderCircle size={15} className="spin pg-status" /> : <CheckCircle2 size={15} className="pg-status" />}
      <span>{active ? '正在运行…' : '已完成'}</span>
      {active ? <small>{items.length} 个步骤</small> : null}
      <ChevronDown size={15} className="pg-chevron" />
    </button>
    {open ? <div className="process-group-body">{items.map((item) => <TimelineRow key={item.id} item={item} onOpenLink={onOpenLink} />)}</div> : null}
  </section>
}

function TimelineRow({ item, onOpenLink }: { item: TimelineItemDto; onOpenLink?: (href: string) => void }) {
  if (item.kind === 'user') {
    const images = item.images ?? []
    const lines = (item.text ?? '').split('\n').filter((line) => !(images.length && line.trim() === '[图片]'))
    return <div className={`msg-row user ${images.length ? 'has-images' : ''}`}><div className="user-msg-stack">{images.length ? <ImageGallery images={images} /> : null}{lines.some((line) => line.length) ? <div className="user-bubble">{lines.map((line, i) => <p key={i}>{line}</p>)}</div> : null}</div></div>
  }
  if (item.kind === 'assistant') return <div className="msg-row assistant"><div className="assistant-body"><Markdown text={item.text ?? ''} streaming={item.streaming} onOpenLink={onOpenLink} /></div></div>
  if (item.kind === 'reasoning') return <ProcessCard className="process-card reasoning" active={item.streaming === true} openWhileActive><summary><Brain size={15} /><span>{item.streaming ? '正在思考…' : '思考过程'}</span><ChevronDown size={14} className="chev" /></summary><div className="reasoning-body">{item.text || '…'}</div></ProcessCard>
  if (item.kind === 'tool' && item.tool) return <ProcessCard className={`process-card tool ${item.tool.status}`} active={item.tool.status === 'running' || item.tool.status === 'preparing'}><summary><ToolStatusIcon status={item.tool.status} /><span className="tool-name">{toolLabel(item.tool.name)}</span><span className="tool-summary">{toolSummary(item.tool.arguments)}</span><ChevronDown size={14} className="chev" /></summary><div className="tool-body"><div className="tool-arg"><span>{item.tool.name}</span><pre>{prettyArgs(item.tool.arguments)}</pre></div>{item.tool.resultPreview ? <div className={`tool-result ${item.tool.resultIsError ? 'error' : ''}`}><pre>{item.tool.resultPreview.slice(0, 8000)}</pre></div> : null}{item.images?.length ? <ImageGallery images={item.images} compact /> : null}</div></ProcessCard>
  if (item.kind === 'notice') return <div className={`notice-card ${item.status === 'error' ? 'error' : ''}`}><CircleAlert size={16} /><div><strong>{item.title}</strong>{item.text ? <p>{item.text}</p> : null}</div></div>
  return null
}

function ToolStatusIcon({ status }: { status: string }) {
  if (status === 'running' || status === 'preparing') return <LoaderCircle size={15} className="spin tool-run" />
  if (status === 'error') return <XCircle size={15} className="tool-err" />
  if (status === 'cancelled') return <Square size={13} className="tool-cancel" />
  return <CheckCircle2 size={15} className="tool-ok" />
}
function toolLabel(name: string): string {
  const map: Record<string, string> = { bash: '终端', pwsh: '终端', read: '读取文件', write: '写入文件', edit: '编辑文件', 'str_replace_editor': '编辑文件', apply_patch: '修改代码', web_fetch: '读取网页', web_search: '搜索网页', task: '子任务', todo_write: '更新待办', present: '交付文件', ask_user_question: '向用户提问', glob: '查找文件', grep: '搜索代码', list: '浏览目录' }
  return map[name] ?? name.replace(/_/g, ' ')
}
function toolSummary(args: string): string {
  try { const o = JSON.parse(args); return String(o.command ?? o.path ?? o.file_path ?? o.pattern ?? o.query ?? o.url ?? o.description ?? '').slice(0, 86) } catch { return args.replace(/\s+/g, ' ').slice(0, 80) }
}
function prettyArgs(args: string): string {
  try { return JSON.stringify(JSON.parse(args), null, 2).slice(0, 6000) } catch { return (args || '（无参数）').slice(0, 6000) }
}

function ArtifactCards({ items, onOpen }: { items: ArtifactRefDto[]; onOpen(id: string): void }) {
  const delivered = items.filter((a) => a.source === 'presented')
  const changes = items.filter((a) => a.source === 'changes')
  const shown = delivered.length ? delivered : changes
  if (!shown.length) return null
  const totalAdded = changes.reduce((n, a) => n + (a.added ?? 0), 0)
  const totalRemoved = changes.reduce((n, a) => n + (a.removed ?? 0), 0)
  return (
    <section className="artifacts-block">
      <div className="artifacts-head"><div><span className="eyebrow">{delivered.length ? 'Deliverables' : 'Changes'}</span><strong>{delivered.length ? `本轮交付 · ${delivered.length} 个文件` : `本轮改动 · ${changes.length} 个文件`}</strong></div>{!delivered.length && changes.length ? <span className="diff-stat"><b>+{totalAdded}</b><i>−{totalRemoved}</i></span> : null}</div>
      <div className="artifact-grid">{shown.slice(0, 8).map((a) => <button type="button" className="artifact-card" key={a.id} onClick={() => onOpen(a.id)}><span className={`file-glyph cat-${a.category}`}>{fileGlyph(a.name)}</span><span className="artifact-copy"><strong>{a.name}</strong><small>{a.description || (a.source === 'changes' ? `+${a.added ?? 0}  −${a.removed ?? 0}` : categoryLabel(a.category))}</small></span></button>)}</div>
      {shown.length > 8 ? <div className="artifact-more">还有 {shown.length - 8} 个文件，在产物列表中查看</div> : null}
    </section>
  )
}
function fileGlyph(name: string): string { const ext = name.split('.').pop()?.toUpperCase() ?? ''; return ext.length <= 4 ? ext : 'FILE' }
function categoryLabel(c?: string): string { return ({ pdf: 'PDF 文档', image: '图片', office: 'Office 文档', markdown: 'Markdown', text: '文本', html: '网页', table: '表格', binary: '文件', diff: '差异' } as Record<string, string>)[c ?? ''] ?? '文件' }

function ModelSheet({ sessionId, current, onClose, onSelected }: { sessionId: string; current?: ModelSelectionDto; onClose(): void; onSelected(s: ModelSelectionDto): void }) {
  const [catalog, setCatalog] = useState<ModelCatalogDto | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const active = current ?? catalog?.default
  const [expanded, setExpanded] = useState('')
  useEffect(() => { void getModels().then((r) => setCatalog(r.catalog)).catch((e) => setError(e.message)) }, [])
  const choose = async (sel: ModelSelectionDto) => {
    const key = `${sel.provider}/${sel.model}/${sel.reasoningEffort ?? ''}`
    if (busy) return
    setBusy(key); setError('')
    try { const r = await selectModel(sessionId, sel); onSelected(r.selected) } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }
  return <div className="sheet-backdrop" onClick={onClose}><div className="bottom-sheet model-sheet" onClick={(e) => e.stopPropagation()}>
    <div className="sheet-top"><div className="sheet-handle" /><div className="sheet-head"><div><span className="eyebrow">Model</span><h2>选择模型</h2></div><button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={19} /></button></div></div><div className="sheet-body">
    {error ? <div className="inline-error"><CircleAlert size={14} />{error}</div> : null}
    {!catalog ? <div className="sheet-loading"><LoaderCircle className="spin" size={19} />正在读取模型目录…</div> : catalog.groups.length === 0 ? <div className="sheet-loading">当前没有可切换的模型分组，使用默认模型。</div> : catalog.groups.map((g) => <div className="model-group" key={g.id}><div className="model-group-name">{g.name}</div>{g.models.map((m) => {
      const selected = active?.provider === g.id && active?.model === m.id
      const open = expanded === `${g.id}/${m.id}` || (selected && (m.reasoningEfforts?.length ?? 0) > 0 && expanded !== 'none')
      return <div key={m.id} className={`model-row-wrap ${selected ? 'selected' : ''}`}><button type="button" className="model-row" onClick={() => { if (m.reasoningEfforts?.length) setExpanded(open ? 'none' : `${g.id}/${m.id}`); else void choose({ provider: g.id, model: m.id }) }}><div><strong>{m.name}</strong>{m.description ? <small>{m.description}</small> : null}</div>{busy === `${g.id}/${m.id}/` ? <LoaderCircle className="spin" size={16} /> : selected ? <Check size={17} /> : null}</button>
        {open && m.reasoningEfforts?.length ? <div className="effort-row">{m.reasoningEfforts.map((e) => <button type="button" key={e.id} disabled={Boolean(busy)} className={selected && active?.reasoningEffort === e.id ? 'active' : ''} onClick={() => void choose({ provider: g.id, model: m.id, reasoningEffort: e.id })}>{busy === `${g.id}/${m.id}/${e.id}` ? <LoaderCircle className="spin" size={12} /> : null}{e.name}</button>)}</div> : null}</div>
    })}</div>)}</div></div></div>
}

function InteractionCard({ item, sessionId, onAnswered, onError }: { item: PendingInteractionDto; sessionId: string; onAnswered(id: string): void; onError(msg: string): void }) {
  const [answers, setAnswers] = useState<Record<string, { selected: string[]; custom: string }>>({})
  const [busy, setBusy] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const qs = item.questions ?? []
  const current = qs[activeIdx]
  useEffect(() => { if (activeIdx >= qs.length) setActiveIdx(0) }, [qs.length, activeIdx])
  if (!current) return null
  const answerOf = (q: QuestionDto) => answers[q.id] ?? { selected: [], custom: '' }
  const setAnswer = (qid: string, next: { selected: string[]; custom: string }) => setAnswers((old) => ({ ...old, [qid]: next }))
  const toggle = (q: QuestionDto, label: string) => {
    const cur = answerOf(q)
    if (q.multiSelect) { const has = cur.selected.includes(label); setAnswer(q.id, { ...cur, selected: has ? cur.selected.filter((x) => x !== label) : [...cur.selected, label] }) }
    else {
      setAnswer(q.id, { ...cur, selected: [label], custom: '' })
      if (qs.length > 1) setTimeout(() => setActiveIdx((i) => Math.min(qs.length - 1, i + 1)), 160)
    }
  }
  const ready = qs.every((q) => { const a = answerOf(q); return a.selected.length > 0 || a.custom.trim().length > 0 })
  const submit = async (skip = false) => {
    if (busy) return
    if (!skip && !ready) { const missing = qs.findIndex((q) => { const a = answerOf(q); return !a.selected.length && !a.custom.trim() }); if (missing >= 0) { setActiveIdx(missing); onError('请先回答当前问题'); return } }
    setBusy(true)
    try {
      const batch = qs.map((q) => { const a = answerOf(q); return skip ? { id: q.id, selected: [] as string[], ...(a.custom ? { custom: a.custom } : {}) } : { id: q.id, selected: a.selected, ...(a.custom.trim() ? { custom: a.custom.trim() } : {}) } })
      await answerInteraction(sessionId, item.id, batch)
      onAnswered(item.id)
    } catch (e: any) { onError(e.message || '提交失败，请重试') } finally { setBusy(false) }
  }
  if (item.kind === 'approval') {
    const q = current
    const approve = q.approveValue || q.options?.find((o) => o.label === q.approveLabel)?.label || q.options?.[0]?.label
    const reject = q.rejectValue || q.options?.find((o) => o.label === q.rejectLabel)?.label || q.options?.[1]?.label
    const answer = async (label?: string) => { if (!label || busy) return; setBusy(true); try { await answerInteraction(sessionId, item.id, [{ id: q.id, selected: [label] }]); onAnswered(item.id) } catch (e: any) { onError(e.message || '提交失败') } finally { setBusy(false) } }
    return <div className="interaction-card approval-card"><div className="interaction-kicker"><span className="kicker-icon warn"><CircleAlert size={15} /></span><div><span>需要你的授权</span><strong>智能体想要执行一个操作</strong></div></div><div className="interaction-question"><Markdown text={item.title} /></div>{q.detail ? <div className="interaction-detail">{q.detail}</div> : null}<div className="approval-actions"><button type="button" className="deny" disabled={busy} onClick={() => void answer(reject)}><X size={16} />{q.rejectLabel || '拒绝'}</button><button type="button" className="allow" disabled={busy} onClick={() => void answer(approve)}>{busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}{q.approveLabel || '允许一次'}</button></div><div className="interaction-foot">仅对本次请求生效 · 在电脑上处理后这里会自动消失</div></div>
  }
  const a = answerOf(current)
  return (
    <div className="interaction-card">
      <div className="interaction-head"><div><span className="eyebrow">{item.kind === 'plan-review' ? 'Plan review' : 'Action needed'}</span><strong>{qs.length > 1 ? `问题 ${activeIdx + 1} / ${qs.length}` : '智能体需要你的回答'}</strong></div><button type="button" className="interaction-skip" onClick={() => void submit(true)} disabled={busy}>跳过</button></div>
      <div className="interaction-question"><Markdown text={current.question} /></div>
      {current.detail ? <div className="interaction-detail"><Markdown text={current.detail.slice(0, 5000)} /></div> : null}
      {current.options?.length ? <div className="option-list">{current.options.map((o, i) => { const on = a.selected.includes(o.label); return <button type="button" key={i} className={`option-btn ${on ? 'selected' : ''} ${current.multiSelect ? 'multi' : ''}`} onClick={() => toggle(current, o.label)}><span className="option-mark">{on ? <Check size={13} /> : null}</span><span><strong>{o.label}</strong>{o.description ? <small>{o.description}</small> : null}</span></button> })}</div> : null}
      <textarea className="answer-custom" rows={2} value={a.custom} onChange={(e) => setAnswer(current.id, { ...a, custom: e.target.value })} placeholder={current.options?.length ? '或输入自定义回答…' : '输入你的回答…'} aria-label="自定义回答" />
      <div className="interaction-actions">
        {qs.length > 1 ? <button type="button" className="quiet-btn" disabled={activeIdx === 0} onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}>上一题</button> : <span />}
        {activeIdx < qs.length - 1 ? <button type="button" className="primary-small" onClick={() => setActiveIdx((i) => i + 1)} disabled={!a.selected.length && !a.custom.trim()}>下一题</button> : <button type="button" className="primary-small" disabled={busy || !ready} onClick={() => void submit()}>{busy ? <LoaderCircle className="spin" size={15} /> : <ArrowUp size={15} />}{item.kind === 'plan-review' ? '确认选择' : '提交回答'}</button>}
      </div>
    </div>
  )
}
