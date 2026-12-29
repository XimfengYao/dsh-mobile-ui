import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Copy, Download, FileText, Image as ImageIcon, LoaderCircle, RefreshCw, X } from 'lucide-react'
import type { ArtifactManifestDto } from '../contracts/protocol.ts'
import { getArtifactDiff, getArtifactManifest, getArtifactText } from './api.ts'
import { Markdown } from './Markdown.tsx'
import { PdfViewer } from './PdfViewer.tsx'

function formatBytes(n?: number): string {
  if (n === undefined || !Number.isFinite(n)) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}

/** Add a viewport declaration to static reports that omit one, so iframe layout stays mobile-width. */
function previewHtmlDocument(source: string): string {
  const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1">'
  if (/<head(?:\s[^>]*)?>/i.test(source)) return source.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${viewport}`)
  if (/<html(?:\s[^>]*)?>/i.test(source)) return source.replace(/<html(?:\s[^>]*)?>/i, (html) => `${html}<head>${viewport}</head>`)
  return `<!doctype html><html><head><meta charset="utf-8">${viewport}</head><body>${source}</body></html>`
}

function parseCsv(source: string, delimiter: string): string[][] {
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

async function fetchBytes(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  let res: Response
  try { res = await fetch(url, { credentials: 'same-origin', signal, cache: 'no-store' }) }
  catch (e) { if (signal.aborted) throw e; throw new Error('网络中断，请重试') }
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`
    try { const j = await res.json(); msg = j?.error?.message ?? msg } catch { /* ignore */ }
    throw new Error(msg)
  }
  return await res.arrayBuffer()
}

export function ArtifactViewer({ artifactId, onClose }: { artifactId: string; onClose: () => void }) {
  const [manifest, setManifest] = useState<ArtifactManifestDto | null>(null)
  const [mode, setMode] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [text, setText] = useState('')
  const [textMeta, setTextMeta] = useState({ eof: true, loading: false, next: 1 })
  const [pdf, setPdf] = useState<ArrayBuffer | null>(null)
  const [diff, setDiff] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [stage, setStage] = useState('')
  const [copied, setCopied] = useState(false)
  const [zoomImage, setZoomImage] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const artifact = manifest?.artifact
  const category = artifact?.category ?? ''

  useEffect(() => {
    const controller = new AbortController()
    setManifest(null); setError(''); setText(''); setPdf(null); setDiff(null); setLoading(true)
    void getArtifactManifest(artifactId).then((m) => {
      if (controller.signal.aborted) return
      setManifest(m)
      setMode(m.preferredMode ?? m.modes.find((x) => x.available)?.id ?? 'download')
    }).catch((e) => { if (!controller.signal.aborted) { setError(e.message || '无法读取产物'); setLoading(false) } })
    return () => controller.abort()
  }, [artifactId, attempt])

  useEffect(() => {
    if (!manifest || !artifact || !mode) return
    const controller = new AbortController()
    setError(''); setLoading(true); setStage('')
    const run = async () => {
      if (mode === 'diff') {
        setStage('正在读取本轮改动对比…')
        const res = await getArtifactDiff(artifactId)
        if (!controller.signal.aborted) setDiff(res.diff)
      } else if (mode === 'pdf' || mode === 'office-pdf') {
        setStage(mode === 'office-pdf' ? '正在把 Office 文档转换为只读预览…' : '正在载入 PDF…')
        setPdf(await fetchBytes(`/api/v1/artifacts/${encodeURIComponent(artifactId)}/preview.pdf`, controller.signal))
      } else if (['text', 'markdown', 'html', 'csv'].includes(mode)) {
        const limit = mode === 'text' ? 500 : 3000
        const res = await getArtifactText(artifactId, 1, limit)
        if (!controller.signal.aborted) { setText(res.content.text); setTextMeta({ eof: res.content.eof, loading: false, next: res.content.offset + res.content.lines }) }
      } else if (mode === 'binary') {
        // no inline mode, download action below
      }
    }
    run().then(() => { if (!controller.signal.aborted) setLoading(false) }).catch((e) => {
      if (!controller.signal.aborted) { setError(e.message || '预览失败'); setLoading(false) }
    })
    return () => controller.abort()
  }, [manifest, mode, artifactId, attempt])


  const loadMore = async () => {
    if (textMeta.loading || textMeta.eof) return
    setTextMeta((s) => ({ ...s, loading: true }))
    try {
      const res = await getArtifactText(artifactId, textMeta.next, 800)
      setText((old) => old + res.content.text)
      setTextMeta({ eof: res.content.eof, loading: false, next: res.content.offset + res.content.lines })
    } catch { setTextMeta((s) => ({ ...s, loading: false })) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { /* unavailable */ }
  }
  const rows = useMemo(() => mode === 'csv' ? parseCsv(text, artifact?.name.toLowerCase().endsWith('.tsv') ? '\t' : ',') : [], [text, mode, artifact?.name])
  const downloadUrl = `/api/v1/artifacts/${encodeURIComponent(artifactId)}/download`

  return (
    <div className="viewer-overlay" role="dialog" aria-modal="true" aria-label={artifact?.name ?? '产物预览'}>
      <header className="viewer-header">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭预览"><ArrowLeft size={21} /></button>
        <div className="viewer-title">
          {category === 'image' ? <ImageIcon size={17} /> : <FileText size={17} />}
          <div><strong>{artifact?.name ?? '正在读取…'}</strong>{artifact?.turn !== undefined ? <span>第 {artifact.turn} 轮产物{artifact.source === 'changes' ? ' · 改动快照' : ''}</span> : null}</div>
        </div>
        {mode === 'download' ? null : <button type="button" className="icon-btn" onClick={() => setAttempt((x) => x + 1)} aria-label="重新载入"><RefreshCw size={17} /></button>}
      </header>
      {manifest && manifest.modes.filter((m) => m.available && m.id !== 'download').length > 1 ? (
        <div className="viewer-modes">{manifest.modes.filter((m) => m.available && m.id !== 'download').map((m) => <button type="button" key={m.id} className={mode === m.id ? 'active' : ''} onClick={() => setMode(m.id)}>{m.label}</button>)}</div>
      ) : null}
      <div className="viewer-scroll" ref={scrollRef}>
        {error ? (
          <div className="viewer-error"><div className="viewer-error-icon"><X size={22} /></div><strong>暂时无法预览</strong><p>{error}</p><button type="button" className="ghost-btn" onClick={() => setAttempt((x) => x + 1)}>重试</button>{mode !== 'download' ? <a className="text-link" href={downloadUrl}>下载原文件</a> : null}</div>
        ) : loading ? (
          <div className="viewer-loading"><LoaderCircle className="spin" size={24} /><span>{stage || '正在准备预览…'}</span></div>
        ) : mode === 'diff' && diff ? (
          <div className="diff-view">
            <div className="diff-summary">{diff.kind === 'text' ? `${diff.display ?? artifact?.name} · +${diff.hunks?.reduce((n: number, h: any) => n + h.lines.filter((l: string) => l.startsWith('+')).length, 0) ?? 0} / -${diff.hunks?.reduce((n: number, h: any) => n + h.lines.filter((l: string) => l.startsWith('-')).length, 0) ?? 0}` : diff.kind === 'binary' ? '二进制文件，无法显示文本差异' : '文件过大，未记录文本差异'}{diff.coarse ? ' · 差异过大，以整文件替换显示' : ''}</div>
            {diff.kind === 'text' ? diff.hunks.map((h: any, hi: number) => <div className="diff-hunk" key={hi}>
              <div className="diff-hunk-head">@@ -{h.oldStart},{h.oldLines} +{h.newStart},{h.newLines} @@</div>
              {h.lines.map((line: string, li: number) => <div key={li} className={`diff-line ${line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : ''}`}><span className="diff-prefix">{line[0] === ' ' ? ' ' : line[0]}</span>{line.slice(1) || ' '}</div>)}
            </div>) : null}
          </div>
        ) : mode === 'pdf' || mode === 'office-pdf' ? (
          pdf ? <PdfViewer data={pdf} /> : null
        ) : mode === 'image' ? (
          <div className={`image-view ${zoomImage ? 'zoomed' : ''}`}><img src={`/api/v1/artifacts/${encodeURIComponent(artifactId)}/blob`} alt={artifact?.name ?? ''} onClick={() => setZoomImage((v) => !v)} onError={() => setError('图片读取失败或文件已不存在')} /></div>
        ) : mode === 'markdown' || mode === 'text' || mode === 'html' || mode === 'csv' ? (
          <>
            {artifact?.name && mode !== 'markdown' ? <div className="doc-toolbar"><span>{formatBytes(artifact.bytes)}{mode === 'html' ? ' · 静态安全预览（脚本已禁用）' : ''}</span>{mode !== 'html' ? <button type="button" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? '已复制' : '复制'}</button> : null}</div> : null}
            {mode === 'markdown' ? <article className="markdown-document"><Markdown text={text} /></article>
              : mode === 'html' ? <iframe className="html-preview" title={artifact?.name ?? 'HTML 预览'} sandbox="" srcDoc={previewHtmlDocument(text)} referrerPolicy="no-referrer" />
              : mode === 'csv' ? <div className="table-scroll"><table className="csv-table"><thead><tr>{rows[0]?.map((c, i) => <th key={i}>{c}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>)}</tbody></table></div>
              : <pre className="plain-document">{text || '（空文件）'}</pre>}
            {!textMeta.eof ? <button type="button" className="load-more" onClick={loadMore} disabled={textMeta.loading}>{textMeta.loading ? '读取中…' : '继续读取更多'}</button> : null}
          </>
        ) : mode === 'binary' ? (
          <div className="viewer-error"><div className="viewer-error-icon"><FileText size={22} /></div><strong>这类文件暂不支持内嵌预览</strong><p>{artifact?.name} 是二进制或未识别的格式，可以下载后用本机应用打开。</p><a className="primary-link" href={downloadUrl}>下载原文件</a></div>
        ) : null}
      </div>
      {!error && mode !== 'binary' && mode !== 'download' ? <footer className="viewer-footer"><a href={downloadUrl}><Download size={15} />下载原文件</a><span>{artifact?.category === 'office' ? '只读 · 由本机 Office 引擎转换' : '只读预览'}</span></footer> : null}
    </div>
  )
}
