import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowUp, Check, ChevronRight, CircleAlert, Folder, FolderOpen, HardDrive,
  LoaderCircle, Pencil, Plus, RefreshCw, Trash2, X,
} from 'lucide-react'
import type { WorkspaceDto } from '../contracts/protocol.ts'
import { listComputerDirectories, type ComputerDirectoryListing } from './api.ts'

/** Full-screen remote chooser for any folder reachable on the computer. */
export function DirectoryPickerOverlay({ onClose, onChoose }: { onClose(): void; onChoose(path: string): Promise<void> }) {
  const [listing, setListing] = useState<ComputerDirectoryListing | null>(null)
  const [pathInput, setPathInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const seqRef = useRef(0)

  const load = useCallback(async (path?: string) => {
    const seq = ++seqRef.current
    setLoading(true); setError('')
    try {
      const next = await listComputerDirectories(path)
      if (seq !== seqRef.current) return
      setListing(next); setPathInput(next.path)
    } catch (e: any) {
      if (seq !== seqRef.current) return
      setError(e?.message || '无法读取电脑目录')
    } finally { if (seq === seqRef.current) setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !submitting) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, submitting])

  const submitPath = (e: FormEvent) => {
    e.preventDefault()
    const value = pathInput.trim()
    if (!value) { setError('请输入电脑上的完整目录路径'); return }
    void load(value)
  }
  const choose = async () => {
    if (!listing || loading || submitting) return
    setSubmitting(true); setError('')
    try { await onChoose(listing.path) }
    catch (e: any) { setError(e?.message || '新建工作区失败') }
    finally { setSubmitting(false) }
  }
  const roots = listing?.roots ?? []
  const activeRoot = listing ? [...roots].filter((r) => {
    const target = listing.path.replace(/[\\/]+/g, '/').toLowerCase()
    const root = r.path.replace(/[\\/]+/g, '/').toLowerCase().replace(/\/$/, '')
    return target === root || target.startsWith(root + '/')
  }).sort((a, b) => b.path.length - a.path.length)[0] : undefined
  const entries = (listing?.entries ?? []).filter((entry) => showHidden || !entry.hidden)
  const parent = listing && listing.crumbs.length > 1 ? listing.crumbs[listing.crumbs.length - 2]!.path : undefined
  return <div className="dir-picker" role="dialog" aria-modal="true" aria-label="选择电脑目录">
    <header className="dir-header">
      <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭目录选择"><X size={21} /></button>
      <div className="dir-title"><strong>选择电脑目录</strong><span>为新建工作区指定电脑上的任意文件夹</span></div>
      <button type="button" className="icon-btn" onClick={() => void load(listing?.path)} aria-label="刷新目录"><RefreshCw size={18} className={loading ? 'spin' : ''} /></button>
    </header>
    <div className="dir-address">
      <button type="button" className="dir-up" onClick={() => parent && void load(parent)} disabled={!parent || loading} aria-label="返回上一级目录" title="上一级"><ArrowUp size={18} /></button>
      <form onSubmit={submitPath}><FolderOpen size={16} /><input value={pathInput} onChange={(e) => setPathInput(e.target.value)} placeholder="电脑目录绝对路径" aria-label="电脑目录路径" autoCapitalize="off" autoCorrect="off" spellCheck={false} /><button type="submit" disabled={loading}>前往</button></form>
    </div>
    {roots.length > 0 ? <div className="dir-roots" aria-label="电脑磁盘和根目录">{roots.map((root) => <button type="button" key={root.path} className={activeRoot?.path === root.path ? 'active' : ''} onClick={() => void load(root.path)} disabled={loading}><HardDrive size={14} />{root.name}</button>)}</div> : null}
    {listing?.crumbs?.length ? <nav className="dir-crumbs" aria-label="当前目录层级">{listing.crumbs.map((crumb, i) => <span key={crumb.path}>{i > 0 ? <ChevronRight size={12} /> : null}<button type="button" onClick={() => void load(crumb.path)} disabled={loading}>{crumb.name}</button></span>)}</nav> : null}
    <div className="dir-list" role="list" aria-label="子目录">
      {loading && !listing ? <div className="dir-state"><LoaderCircle className="spin" size={22} /><span>正在读取电脑目录…</span></div>
        : error && !listing ? <div className="viewer-error"><div className="viewer-error-icon"><CircleAlert size={22} /></div><strong>无法读取目录</strong><p>{error}</p><button type="button" className="ghost-btn" onClick={() => void load(pathInput.trim() || undefined)}>重试</button></div>
          : listing ? <>{entries.map((entry) => <button type="button" role="listitem" className="dir-row" key={entry.path} onClick={() => void load(entry.path)} disabled={loading}><span className="dir-row-icon"><Folder size={18} /></span><span className="dir-row-name">{entry.name}</span><ChevronRight size={15} /></button>)}
            {!entries.length ? <div className="dir-empty"><FolderOpen size={24} /><strong>这个目录下没有子文件夹</strong><p>可以滚回上一级，或直接使用当前目录创建工作区。</p></div> : null}
            {loading ? <div className="dir-loading-inline"><LoaderCircle className="spin" size={16} />正在读取…</div> : null}
            {listing.truncated ? <p className="dir-note">子目录较多，仅显示前一部分；可直接在上方输入更深的路径。</p> : null}
          </> : null}
    </div>
    <footer className="dir-footer">
      {error && listing ? <div className="inline-error"><CircleAlert size={14} /><span>{error}</span></div> : null}
      <label className="dir-hidden"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />显示隐藏目录（以 . 开头）</label>
      <div className="dir-choose"><div><small>将使用此目录</small><strong title={listing?.path}>{listing?.path || '尚未选择'}</strong></div><button type="button" className="sheet-primary" onClick={() => void choose()} disabled={!listing || loading || submitting}>{submitting ? <LoaderCircle className="spin" size={18} /> : <Check size={18} />}{submitting ? '正在新建工作区…' : '使用此目录新建工作区'}</button></div>
    </footer>
  </div>
}

/** Actions for one home-screen workspace, shown in the pinned bottom-sheet style. */
export function WorkspaceActionsSheet({ workspace, onClose, onNewSession, onFiles, onRename, onDelete, initialMode = 'menu' }: {
  workspace: WorkspaceDto
  onClose(): void
  onNewSession(): Promise<void>
  onFiles?(): void
  onRename(title: string): Promise<void>
  onDelete(): Promise<void>
  initialMode?: 'menu' | 'rename' | 'delete'
}) {
  const [mode, setMode] = useState<'menu' | 'rename' | 'delete'>(initialMode)
  const [title, setTitle] = useState(workspace.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (task: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError('')
    try { await task() } catch (e: any) { setError(e?.message || '操作失败') }
    finally { setBusy(false) }
  }
  const heading = mode === 'rename' ? '重命名工作区' : mode === 'delete' ? '移除工作区' : workspace.name
  return <div className="sheet-backdrop" onClick={() => { if (!busy) onClose() }}>
    <div className="bottom-sheet ws-action-sheet" role="dialog" aria-modal="true" aria-label={`工作区操作：${workspace.name}`} onClick={(e) => e.stopPropagation()}>
      <div className="sheet-top"><div className="sheet-handle" /><div className="sheet-head"><div><span className="eyebrow">Workspace actions</span><h2>{heading}</h2></div><button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label="关闭工作区操作"><X size={19} /></button></div></div>
      <div className="sheet-body ws-action-body">
        {mode === 'menu' ? <>
          <div className="ws-action-path"><FolderOpen size={15} /><span title={workspace.path}>{workspace.path || '未记录目录'}</span></div>
          <div className="ws-action-list">
            <button type="button" className="ws-action-item primary" disabled={busy} onClick={() => void run(onNewSession)}><span className="ws-action-icon"><Plus size={18} /></span><span><strong>{busy ? '正在创建会话…' : '在此工作区新建会话'}</strong><small>立即用默认模型和预设开始对话</small></span><ChevronRight size={15} /></button>
            {onFiles ? <button type="button" className="ws-action-item" disabled={busy} onClick={onFiles}><span className="ws-action-icon"><FolderOpen size={18} /></span><span><strong>文件预览</strong><small>只读浏览这个工作区的文件</small></span><ChevronRight size={15} /></button> : null}
            <button type="button" className="ws-action-item" disabled={busy} onClick={() => { setError(''); setMode('rename') }}><span className="ws-action-icon"><Pencil size={18} /></span><span><strong>重命名工作区</strong><small>只修改显示名称，不改电脑目录</small></span><ChevronRight size={15} /></button>
            <button type="button" className="ws-action-item danger" disabled={busy} onClick={() => { setError(''); setMode('delete') }}><span className="ws-action-icon"><Trash2 size={18} /></span><span><strong>移除工作区</strong><small>只移除列表登记，不删除磁盘文件</small></span><ChevronRight size={15} /></button>
          </div>
        </> : mode === 'rename' ? <form className="ws-action-form" onSubmit={(e) => { e.preventDefault(); void run(() => onRename(title)) }}>
          <label htmlFor="ws-rename-input">新的工作区名称</label>
          <input id="ws-rename-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus placeholder="输入工作区名称" />
          <p>重命名只影响 DSH 中的显示名称，不会重命名或移动电脑上的文件夹。</p>
          {error ? <div className="inline-error"><CircleAlert size={14} /><span>{error}</span></div> : null}
          <div className="ws-action-buttons"><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="primary" disabled={busy || !title.trim()}>{busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}{busy ? '正在保存…' : '保存名称'}</button></div>
        </form> : <>
          <div className="ws-delete-warning"><div className="viewer-error-icon"><Trash2 size={20} /></div><strong>移除「{workspace.name}」的登记？</strong><p>电脑目录 <code>{workspace.path}</code> 和已有会话记录都会保留，不会被删除；之后可以重新选择该目录登记为工作区。</p></div>
          {error ? <div className="inline-error"><CircleAlert size={14} /><span>{error}</span></div> : null}
          <div className="ws-action-buttons"><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="button" className="danger" disabled={busy} onClick={() => void run(onDelete)}>{busy ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}{busy ? '正在移除…' : '确认移除工作区'}</button></div>
        </>}
      </div>
    </div>
  </div>
}
