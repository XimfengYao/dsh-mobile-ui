/**
 * Markdown link preparation for the mobile transcript.
 *
 * marked percent-encodes Windows backslashes and treats a backslash before a
 * dot (`\.artifacts`) as Markdown escaping; DOMPurify then removes unknown
 * `c:` / `file:` hrefs, leaving an <a> without href that cannot be tapped.
 * Normalize Windows destinations before parsing, then mark local paths as
 * actionable references while leaving normal web links to the browser.
 */
export type MarkdownLinkKind = 'external' | 'local' | 'anchor' | 'unsafe'

function normalizeDestination(target: string): string {
  const trimmed = target.trim()
  return /^[A-Za-z]:\\/.test(trimmed) ? trimmed.replace(/\\/g, '/') : trimmed
}

/** Rewrite link destinations outside fenced code so Windows paths survive marked. */
export function normalizeMarkdownLinkSources(source: string): string {
  let fence: string | null = null
  return source.split('\n').map((line) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (fence === null) { fence = marker; return line }
      if (marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) { fence = null; return line }
    }
    if (fence !== null) return line
    return line
      .replace(/\]\(\s*<([^>\n]+)>\s*\)/g, (_whole, target: string) => `](<${target.replace(/\\/g, '/')}>)`)
      .replace(/\]\(([^)\n]+)\)/g, (whole, target: string) => {
        const next = normalizeDestination(target)
        return next === target.trim() ? whole : `](${next})`
      })
  }).join('\n')
}

/** Classify an href as emitted by marked (already HTML-attribute escaped). */
export function classifyMarkdownHref(rawHref: string): MarkdownLinkKind {
  const href = rawHref.trim().replace(/&amp;/gi, '&')
  if (!href) return 'unsafe'
  if (href.startsWith('#')) return 'anchor'
  if (/^\/\/[^/]/.test(href)) return 'external'
  if (/^(?:https?:|mailto:|tel:|sms:)/i.test(href)) return 'external'
  if (/^(?:javascript|data|vbscript|blob):/i.test(href)) return 'unsafe'
  if (/^file:\/\//i.test(href)) return 'local'
  let decoded = href
  try { decoded = decodeURIComponent(href) } catch { /* classify the raw value */ }
  if (/^[A-Za-z]:[\\/]/.test(decoded) || /^\\\\/.test(decoded)) return 'local'
  if (decoded.startsWith('/')) return 'local'
  // Unknown URI schemes remain inert; relative paths are workspace/local links.
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(href)) return 'unsafe'
  return 'local'
}

/**
 * marked escapes these characters in href. Keep the browser-safe encoded form
 * in data-local-href; the Host decodes it when resolving the workspace target.
 */
export function markLocalMarkdownAnchors(rawHtml: string, interactive = false): string {
  return rawHtml.replace(/<a href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (whole, href: string, attrs: string, inner: string) => {
    if (classifyMarkdownHref(href) !== 'local') return whole
    if (!interactive) return `<a class="md-local-ref">${inner}</a>`
    return `<a data-local-link="" data-local-href="${href}" role="button" tabindex="0"${attrs}>${inner}</a>`
  })
}
