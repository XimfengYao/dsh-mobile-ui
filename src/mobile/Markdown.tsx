import { useEffect, useRef } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'
import { markLocalMarkdownAnchors, normalizeMarkdownLinkSources } from './markdown-links.ts'

marked.setOptions({ gfm: true, breaks: true })
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && !node.hasAttribute('data-local-link')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

export function renderMarkdown(source: string, interactiveLocalLinks = false): string {
  let html = ''
  try {
    const raw = marked.parse(normalizeMarkdownLinkSources(source), { async: false }) as string
    html = markLocalMarkdownAnchors(raw, interactiveLocalLinks)
  } catch { html = escapeHtml(source).replace(/\n/g, '<br>') }
  return DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'script', 'iframe', 'form', 'object', 'embed'], FORBID_ATTR: ['style', 'onerror', 'onclick'] })
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export function Markdown({ text, streaming = false, className = '', onOpenLink }: { text: string; streaming?: boolean; className?: string; onOpenLink?: (href: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const html = renderMarkdown(text, Boolean(onOpenLink))
  useEffect(() => {
    if (!ref.current) return
    ref.current.querySelectorAll<HTMLElement>('pre code').forEach((el) => {
      if (el.dataset.highlighted) return
      try {
        const language = el.className.match(/language-([\w-]+)/)?.[1] ?? ''
        if (hljs.getLanguage(language)) {
          el.innerHTML = hljs.highlight(el.textContent ?? '', { language }).value
        }
        el.dataset.highlighted = '1'
        el.classList.add('hljs')
      } catch { /* keep plain */ }
    })
  }, [html])
  const openFrom = (target: EventTarget | null) => {
    if (!onOpenLink || !(target instanceof Element)) return false
    const anchor = target.closest('a[data-local-link]')
    if (!anchor || !ref.current?.contains(anchor)) return false
    const href = anchor.getAttribute('data-local-href')
    if (!href) return false
    onOpenLink(href)
    return true
  }
  return <div
    ref={ref}
    className={`md ${streaming ? 'is-streaming' : ''} ${onOpenLink ? 'has-link-actions' : ''} ${className}`}
    onClick={(e) => { if (openFrom(e.target)) e.preventDefault() }}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { if (openFrom(e.target)) e.preventDefault() } }}
    dangerouslySetInnerHTML={{ __html: html }}
  />
}
