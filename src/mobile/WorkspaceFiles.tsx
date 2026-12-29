import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft, Check, ChevronDown, ChevronRight, CircleAlert, Copy, Download, Eye, FileText,
  FolderOpen, Image as ImageIcon, LoaderCircle, RefreshCw, X,
} from 'lucide-react'
import hljs from 'highlight.js/lib/common'
import { workspaceFileInfo, type WorkspacePreviewKind } from '../contracts/file-kinds.ts'
import { getWorkspaceFileText, listWorkspaceFiles, workspaceFileRawUrl, type WorkspaceFileEntry, type WorkspaceListing } from './api.ts'
import { Markdown } from './Markdown.tsx'
import { PdfViewer } from './PdfViewer.tsx'

interface DirState { listing?: WorkspaceListing; loading?: boolean; error?: string }

function formatSize(n?: number): string {
  if (n === undefined || !Number.isFinite(n)) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}
function entryPath(dirPath: string, name: string): string { return dirPath ? `${dirPath}/${name}` : name }
function sortEntries(entries: WorkspaceFileEntry[]): WorkspaceFileEntry[] {
  return [...entries].sort((a, b) => Number(b.type === 'directory') - Number(a.type === 'directory') || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
}
function baseName(path: string): string { return path.split('/').pop() || path }
function previewHtmlDocument(source: string): string {
  const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1">'
  if (/<head(?:\s[^>]*)?>/i.test(source)) return source.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${viewport}`)
  if (/<html(?:\s[^>]*)?>/i.test(source)) return source.replace(/<html(?:\s[^>]*)?>/i, (html) => `${html}<head>${viewport}</head>`)
  return `<!doctype html><html><head><meta charset="utf-8">${viewport}</head><body>${source}</body></html>`
}
function parseDelimited(source: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!
    if (quoted) {
      if (ch === '"') { if (source[i + 1] === '"') { field += '"'; i++ } else quoted = false }
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === delimiter) { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (ch !== '\r') field += ch
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.length))
}
function escapeHtml(value: string): string { return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)) }

const HLJS_LANG: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  json: 'json', jsonc: 'json', json5: 'json', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini',
  xml: 'xml', html: 'xml', htm: 'xml', vue: 'xml', svg: 'xml', css: 'css', scss: 'scss', less: 'less',
  py: 'python', pyi: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', kts: 'kotlin', scala: 'scala', swift: 'swift',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php',
  sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash', ps1: 'powershell', psm1: 'powershell', bat: 'dos', cmd: 'dos',
  sql: 'sql', graphql: 'graphql', gql: 'graphql', proto: 'protobuf', dockerfile: 'dockerfile', makefile: 'makefile', cmake: 'cmake',
  lua: 'lua', r: 'r', dart: 'dart', diff: 'diff', patch: 'diff', tex: 'latex', md: 'markdown', markdown: 'markdown',
}

function FileGlyph({ name, size = 16 }: { name: string; size?: number }) {
  const info = workspaceFileInfo(name)
  if (info.kind === 'image') return <ImageIcon size={size} />
  return <FileText size={size} />
}

function CodeView({ text, path }: { text: string; path: string }) {
  const name = baseName(path)
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : name.toLowerCase()
  const html = useMemo(() => {
    if (!text) return ''
    const language = HLJS_LANG[ext] ?? ''
    try {
      if (language && hljs.getLanguage(language)) return hljs.highlight(text, { language, ignoreIllegals: true }).value
    } catch { /* fall back to escaped plain text */ }
    return escapeHtml(text)
  }, [text, ext])
  const lineCount = Math.max(1, text.split('\n').length)
  return (
    <div className="ws-code-scroll">
      <div className="ws-code-lines" aria-hidden="true">{Array.from({ length: lineCount }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
      <pre className="ws-code-pre"><code className="hljs" dangerouslySetInnerHTML={{ __html: html || (text ? '' : '（空文件）') }} /></pre>
    </div>
  )
}

export function WorkspaceFilePreview({ sessionId, path, onBack, embedded = false }: { sessionId: string; path: string; onBack(): void; embedded?: boolean }) {
  const name = baseName(path)
  const info = useMemo(() => workspaceFileInfo(name), [name])
  const [text, setText] = useState('')
  const [meta, setMeta] = useState({ eof: true, loading: false, next: 1, bytes: undefined as number | undefined })
  const [pdf, setPdf] = useState<ArrayBuffer | null>(null)
  const [loading, setLoading] = useState(info.isText || info.kind === 'pdf')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [copied, setCopied] = useState(false)
  const [htmlMode, setHtmlMode] = useState<'preview' | 'source'>('preview')
  const [zoomImage, setZoomImage] = useState(false)
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const rawUrl = workspaceFileRawUrl(sessionId, path)
  const downloadUrl = workspaceFileRawUrl(sessionId, path, true)

  useEffect(() => {
    if (!info.isText && info.kind !== 'pdf') return
    const controller = new AbortController()
    setLoading(true); setError(''); setText(''); setPdf(null)
    const run = async () => {
      if (info.kind === 'pdf') {
        let res: Response
        try { res = await fetch(rawUrl, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal }) }
        catch (e) { if (controller.signal.aborted) return; throw new Error('网络中断，请重试') }
        if (!res.ok) {
          let msg = `读取失败 (${res.status})`
          try { const j = await res.json(); msg = j?.error?.message ?? msg } catch { /* ignore */ }
          throw new Error(msg)
        }
        const buffer = await res.arrayBuffer()
        if (!controller.signal.aborted) setPdf(buffer)
      } else {
        const res = await getWorkspaceFileText(sessionId, path, 1, info.kind === 'code' ? 1200 : 2000)
        if (controller.signal.aborted) return
        setText(res.content.text)
        setMeta({ eof: res.content.eof, loading: false, next: res.content.offset + res.content.lines, bytes: res.content.bytes })
      }
    }
    void run().then(() => { if (!controller.signal.aborted) setLoading(false) }).catch((e: any) => { if (!controller.signal.aborted) { setError(e?.message || '文件读取失败'); setLoading(false) } })
    return () => controller.abort()
  }, [sessionId, path, info.kind, info.isText, rawUrl, attempt])

  const loadMore = async () => {
    if (meta.loading || meta.eof) return
    setMeta((s) => ({ ...s, loading: true }))
    try {
      const res = await getWorkspaceFileText(sessionId, path, meta.next, 1600)
      setText((old) => old + (old && res.content.text ? '\n' : '') + res.content.text)
      setMeta({ eof: res.content.eof, loading: false, next: res.content.offset + res.content.lines, bytes: res.content.bytes ?? meta.bytes })
    } catch { setMeta((s) => ({ ...s, loading: false })) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { /* clipboard may be unavailable */ }
  }
  const rows = useMemo(() => info.kind === 'table' ? parseDelimited(text, info.ext === 'tsv' ? '\t' : ',') : [], [text, info.kind, info.ext])
  const kindLabel: Record<WorkspacePreviewKind, string> = { image: '图片', pdf: 'PDF 文档', markdown: 'Markdown', html: '网页源码', table: info.ext === 'tsv' ? 'TSV 表格' : 'CSV 表格', code: '只读源码', binary: '二进制文件' }

  return (
    <div className={`ws-preview ${embedded ? 'embedded' : ''}`}>
      <div className="ws-preview-head">
        {!embedded ? <button type="button" className="icon-btn ws-preview-back" onClick={onBack} aria-label="返回文件树"><ArrowLeft size={19} /></button> : null}
        {!embedded ? <span className={`file-glyph ws-file-glyph kind-${info.kind}`}>{info.ext.slice(0, 4).toUpperCase() || 'FILE'}</span> : null}
        {embedded
          ? <div className="ws-preview-title embedded-path"><span>{kindLabel[info.kind]} · {path}</span></div>
          : <div className="ws-preview-title"><strong>{name}</strong><span>{kindLabel[info.kind]} · {path}</span></div>}
        {info.isText && !loading && !error ? <button type="button" className="icon-btn" onClick={copy} aria-label="复制文件内容">{copied ? <Check size={16} /> : <Copy size={16} />}</button> : null}
        <a className="icon-btn" href={downloadUrl} download={name} aria-label="下载原文件" title="下载原文件"><Download size={17} /></a>
      </div>
      {info.kind === 'html' && info.isText && !loading && !error ? <div className="ws-mode-tabs"><button type="button" className={htmlMode === 'preview' ? 'active' : ''} onClick={() => setHtmlMode('preview')}><Eye size={14} />安全预览</button><button type="button" className={htmlMode === 'source' ? 'active' : ''} onClick={() => setHtmlMode('source')}>源码</button></div> : null}
      <div className="ws-preview-scroll">
        {error ? (
          <div className="viewer-error"><div className="viewer-error-icon"><CircleAlert size={22} /></div><strong>暂时无法预览</strong><p>{error}</p><button type="button" className="ghost-btn" onClick={() => setAttempt((x) => x + 1)}>重试</button><a className="text-link" href={downloadUrl} download={name}>下载原文件</a></div>
        ) : info.kind === 'binary' || info.kind === 'image' && imageStatus === 'error' ? (
          <div className="viewer-error"><div className="viewer-error-icon"><FileText size={22} /></div><strong>{info.kind === 'binary' ? '这类文件暂不支持内嵌预览' : '图片读取失败或已不存在'}</strong><p>{name} 可以在只读文件树中下载后使用本机应用打开。</p>{info.kind === 'binary' ? <a className="primary-link" href={downloadUrl} download={name}>下载原文件</a> : <button type="button" className="ghost-btn" onClick={() => { setImageStatus('loading'); setAttempt((x) => x + 1) }}>重试</button>}</div>
        ) : loading ? (
          <div className="viewer-loading"><LoaderCircle className="spin" size={24} /><span>{info.kind === 'pdf' ? '正在载入 PDF…' : '正在读取文件…'}</span></div>
        ) : info.kind === 'image' ? (
          <div className={`image-view ws-image-view ${zoomImage ? 'zoomed' : ''}`}>
            {imageStatus === 'loading' ? <div className="ws-image-loading"><LoaderCircle className="spin" size={22} /></div> : null}
            <img key={attempt} src={`${rawUrl}${attempt ? `${rawUrl.includes('?') ? '&' : '?'}retry=${attempt}` : ''}`} alt={name} onClick={() => setZoomImage((v) => !v)} onLoad={() => setImageStatus('ready')} onError={() => setImageStatus('error')} />
          </div>
        ) : info.kind === 'pdf' ? (
          pdf ? <PdfViewer data={pdf} /> : null
        ) : info.kind === 'markdown' ? (
          <article className="markdown-document ws-document"><Markdown text={text} />{!meta.eof ? <button type="button" className="load-more" onClick={() => void loadMore()} disabled={meta.loading}>{meta.loading ? '读取中…' : '继续读取更多'}</button> : null}</article>
        ) : info.kind === 'html' && htmlMode === 'preview' ? (
          <iframe className="html-preview ws-html-preview" title={`${name} 预览`} sandbox="" srcDoc={previewHtmlDocument(text)} referrerPolicy="no-referrer" />
        ) : info.kind === 'table' ? (
          <div className="ws-table-wrap"><div className="doc-toolbar ws-doc-meta"><span>{rows.length} 行 · {formatSize(meta.bytes)}</span></div><div className="table-scroll"><table className="csv-table"><thead>{rows[0] ? <tr>{rows[0].map((c, i) => <th key={i}>{c}</th>)}</tr> : null}</thead><tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>)}</tbody></table></div>{!meta.eof ? <button type="button" className="load-more" onClick={() => void loadMore()} disabled={meta.loading}>{meta.loading ? '读取中…' : '继续读取更多行'}</button> : null}</div>
        ) : (
          <><CodeView text={text} path={path} />{!meta.eof ? <button type="button" className="load-more ws-load-more" onClick={() => void loadMore()} disabled={meta.loading}>{meta.loading ? '读取中…' : '继续读取更多行'}</button> : null}</>
        )}
      </div>
      {!error && info.kind !== 'binary' && info.kind !== 'image' ? <div className="viewer-footer ws-preview-foot"><span>{formatSize(meta.bytes)}</span><span>只读预览{info.kind === 'html' ? ' · 脚本已禁用' : ''}</span></div> : null}
    </div>
  )
}

/** Read-only workspace explorer opened from a conversation. Directories load lazily on expansion. */
export function WorkspaceFilesPanel({ sessionId, workspaceName, onClose }: { sessionId: string; workspaceName?: string; onClose(): void }) {
  const [dirs, setDirs] = useState<Record<string, DirState>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [showHidden, setShowHidden] = useState(false)
  const [selected, setSelected] = useState('')
  const [rootAttempt, setRootAttempt] = useState(0)

  const loadDir = useCallback(async (path: string, force = false) => {
    setDirs((old) => ({ ...old, [path]: { ...(force ? {} : old[path]), loading: true, error: undefined } }))
    try {
      const res = await listWorkspaceFiles(sessionId, path === '' ? '.' : path)
      setDirs((old) => ({ ...old, [path]: { listing: res.listing, loading: false } }))
    } catch (e: any) {
      setDirs((old) => ({ ...old, [path]: { ...old[path], loading: false, error: e?.message || '目录读取失败' } }))
    }
  }, [sessionId])
  useEffect(() => { setDirs({}); setExpanded(new Set()); void loadDir('') }, [loadDir, rootAttempt])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (selected) setSelected(''); else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, onClose])
  const toggle = (path: string) => {
    setExpanded((old) => {
      const next = new Set(old)
      if (next.has(path)) next.delete(path)
      else { next.add(path); if (!dirs[path]?.listing && !dirs[path]?.loading) void loadDir(path) }
      return next
    })
  }
  const refreshAll = () => { setSelected(''); setExpanded(new Set()); setDirs({}); setRootAttempt((x) => x + 1) }
  const root = dirs['']
  const renderEntries = (dirKey: string, depth: number): React.ReactNode => {
    const state = dirs[dirKey]
    if (!state?.listing) return null
    const entries = sortEntries(state.listing.entries).filter((e) => showHidden || !e.name.startsWith('.'))
    if (!entries.length) return <div className="ws-tree-empty" style={{ paddingLeft: 18 + Math.min(depth, 10) * 14 }}>{state.listing.entries.length ? '没有匹配的可见文件' : '空目录'}</div>
    return entries.map((entry) => {
      const path = entryPath(state.listing!.path, entry.name)
      if (entry.type === 'directory') {
        const open = expanded.has(path)
        const child = dirs[path]
        return <div className="ws-tree-branch" key={`d:${path}`}>
          <button type="button" className={`ws-tree-row dir ${open ? 'open' : ''}`} style={{ paddingLeft: 8 + Math.min(depth, 10) * 14 }} onClick={() => toggle(path)} aria-expanded={open} title={path}>
            {child?.loading ? <LoaderCircle size={13} className="spin ws-tree-chev" /> : open ? <ChevronDown size={14} className="ws-tree-chev" /> : <ChevronRight size={14} className="ws-tree-chev" />}
            <FolderOpen size={16} className="ws-tree-icon folder" /><span className="ws-tree-name">{entry.name}</span>
          </button>
          {open ? child?.error ? <div className="ws-tree-error" style={{ paddingLeft: 28 + Math.min(depth + 1, 10) * 14 }}><CircleAlert size={13} /><span>{child.error}</span><button type="button" onClick={() => void loadDir(path)}>重试</button></div> : child?.listing ? <div className="ws-tree-children">{renderEntries(path, depth + 1)}</div> : null : null}
        </div>
      }
      const info = workspaceFileInfo(entry.name)
      return <button type="button" key={`f:${path}`} className={`ws-tree-row file ${selected === path ? 'active' : ''}`} style={{ paddingLeft: 26 + Math.min(depth, 10) * 14 }} onClick={() => setSelected(path)} title={path}>
        <span className={`ws-tree-icon kind-${info.kind}`}><FileGlyph name={entry.name} size={15} /></span><span className="ws-tree-name">{entry.name}</span>{entry.size !== undefined ? <small>{formatSize(entry.size)}</small> : null}
      </button>
    })
  }

  return (
    <div className="viewer-overlay workspace-files" role="dialog" aria-modal="true" aria-label="当前工作区文件">
      <header className="viewer-header ws-files-header">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭文件预览"><ArrowLeft size={21} /></button>
        <div className="viewer-title"><FolderOpen size={18} /><div><strong>工作区文件</strong><span>{workspaceName ? `${workspaceName} · ` : ''}只读浏览与预览</span></div></div>
        <button type="button" className="icon-btn" onClick={refreshAll} aria-label="刷新文件树"><RefreshCw size={17} className={root?.loading ? 'spin' : ''} /></button>
      </header>
      <div className={`ws-files-body ${selected ? 'has-file' : ''}`}>
        <section className="ws-tree-pane" aria-label="工作区文件树">
          <div className="ws-tree-tools"><span><FolderOpen size={14} />{workspaceName || '当前工作区'}</span><label className="ws-hidden-toggle"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />显示隐藏项</label></div>
          <div className="ws-tree-scroll" role="tree" aria-label="文件树">
            {root?.loading && !root.listing ? <div className="ws-tree-status"><LoaderCircle className="spin" size={18} />正在读取工作区…</div> : root?.error ? <div className="ws-tree-status error"><CircleAlert size={17} /><span>{root.error}</span><button type="button" className="ghost-btn" onClick={() => void loadDir('', true)}>重新加载</button></div> : root?.listing ? <>
              {renderEntries('', 0)}
              {root.listing.truncated ? <div className="ws-tree-note">当前目录条目较多，仅显示前一部分。</div> : null}
              <div className="ws-tree-note">点击文件夹逐级展开，点击文件只读预览。</div>
            </> : null}
          </div>
          <div className="ws-tree-foot"><span>{root?.listing ? `${root.listing.entries.filter((e) => showHidden || !e.name.startsWith('.')).length} 项` : ''}</span><span>工作区只读 · 不会修改文件</span></div>
        </section>
        <section className="ws-preview-pane" aria-label="文件预览">
          {selected ? <WorkspaceFilePreview key={`${sessionId}:${selected}`} sessionId={sessionId} path={selected} onBack={() => setSelected('')} /> : <div className="ws-preview-empty"><div className="empty-glyph"><FileText size={24} /></div><strong>选择一个文件开始预览</strong><p>支持代码与文本、Markdown、CSV/TSV、HTML 安全预览、图片和 PDF。</p></div>}
        </section>
      </div>
    </div>
  )
}
