import { useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'

pdfjs.GlobalWorkerOptions.workerSrc = '/assets/pdf.worker.mjs'

let pdfDocumentTaskId = 0
async function openPdf(data: ArrayBuffer): Promise<{ doc: PDFDocumentProxy; destroy(): Promise<void> }> {
  const task = pdfjs.getDocument({ data, cMapUrl: '/assets/cmaps/', cMapPacked: true, standardFontDataUrl: '/assets/standard_fonts/' })
  void pdfDocumentTaskId
  pdfDocumentTaskId += 1
  const doc = await task.promise
  // PDF.js v6 removes destroy() from the document proxy; the loading task owns
  // worker/document teardown.
  return { doc, destroy: () => task.destroy() }
}

function PdfPage({ doc, number, zoom }: { doc: PDFDocumentProxy; number: number; zoom: number }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(number <= 2)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const laidOut = size.width > 0
  useEffect(() => {
    const el = wrapRef.current
    if (!el || visible) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '600px 0px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [visible])
  useEffect(() => {
    let cancelled = false
    let task: { cancel(): void; promise: Promise<void> } | undefined
    if (!visible) return
    void (async () => {
      try {
        const page = await doc.getPage(number)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const available = Math.max(240, Math.min(window.innerWidth, 820) - 32)
        const fit = available / base.width
        const cssScale = Math.min(3, Math.max(.15, fit * zoom))
        const cssViewport = page.getViewport({ scale: cssScale })
        setSize({ width: cssViewport.width, height: cssViewport.height })
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
        const renderViewport = page.getViewport({ scale: cssScale * dpr })
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = Math.floor(renderViewport.width)
        canvas.height = Math.floor(renderViewport.height)
        canvas.style.width = `${Math.floor(cssViewport.width)}px`
        canvas.style.height = `${Math.floor(cssViewport.height)}px`
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        task = page.render({ canvasContext: ctx, viewport: renderViewport, canvas } as any)
        await task.promise
      } catch (error) {
        if (!cancelled && (error as any)?.name !== 'RenderingCancelledException') console.warn('pdf page render failed', error)
      }
    })()
    return () => { cancelled = true; try { task?.cancel() } catch { /* ignore */ } }
  }, [doc, number, visible, zoom, laidOut])
  return (
    <div ref={wrapRef} className="pdf-page-wrap" data-page={number}>
      {laidOut ? <div style={{ width: size.width, height: size.height }} className="pdf-page-box">
        <canvas ref={canvasRef} aria-label={`PDF 第 ${number} 页`} />
        {!canvasRef.current?.width ? <div className="pdf-loading"><span className="spinner" /></div> : null}
      </div> : <div className="pdf-page-skeleton"><span className="spinner" /></div>}
    </div>
  )
}

export function PdfViewer({ data }: { data: ArrayBuffer }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    let active = true
    let loaded: { doc: PDFDocumentProxy; destroy(): Promise<void> } | undefined
    setDoc(null); setError(''); setZoom(1)
    void openPdf(data).then((handle) => { loaded = handle; if (active) setDoc(handle.doc); else void handle.destroy() }).catch((e) => { if (active) setError(e?.message || 'PDF 解析失败') })
    return () => { active = false; if (loaded) void loaded.destroy() }
  }, [data])
  if (error) return <div className="viewer-error">{error}</div>
  if (!doc) return <div className="viewer-loading"><span className="spinner" />正在载入 PDF…</div>
  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <button type="button" onClick={() => setZoom((z) => Math.max(.5, +(z - .25).toFixed(2)))} aria-label="缩小">−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => setZoom((z) => Math.min(3, +(z + .25).toFixed(2)))} aria-label="放大">＋</button>
        <button type="button" onClick={() => setZoom(1)}>适应宽度</button>
        <span className="pdf-count">{doc.numPages} 页</span>
      </div>
      <div className="pdf-pages">
        {Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i + 1} doc={doc} number={i + 1} zoom={zoom} />)}
      </div>
    </div>
  )
}
