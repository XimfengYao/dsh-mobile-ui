import * as React from 'react'

const ADMIN_URL = 'http://127.0.0.1:32188/admin'
const ADMIN_TAB_ID = 'maplebytes-dsh-mobile-ui-admin'
const STYLE_ID = 'maplebytes-dsh-mobile-ui/footer-icon.css'
const LAUNCHER_MARK = 'data-dsh-mobile-launcher'
const ANCHOR = '[data-slot="sidebar.settings"] [data-slot="settings.launcher"]'
const LAUNCHER_CSS = `
.dshmw_footAction:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))!important;color:var(--dsw-alias-label-primary,#1f2937)!important}
.dshmw_footAction:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#3b82f6));outline-offset:-2px}
.dshmw_footAction[data-dshmw-error]{color:var(--dsw-alias-state-error-primary,#c2413b)!important}
`

/** Admin page rendered inside DSH's right sidebar tab, not a browser popup. */
function AdminBody(): React.ReactElement {
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0, background: '#f6f4ef' } },
    React.createElement('iframe', {
      src: ADMIN_URL,
      title: '@maplebytes/dsh-mobile-ui 配对管理',
      style: { flex: '1 1 auto', width: '100%', height: '100%', border: 0, display: 'block', background: '#f6f4ef' },
    }),
  )
}

const PHONE_PATHS = [
  'M9.5 2.6h5A2.5 2.5 0 0 1 17 5.1v13.8a2.5 2.5 0 0 1-2.5 2.5h-5A2.5 2.5 0 0 1 7 18.9V5.1a2.5 2.5 0 0 1 2.5-2.5Z',
  'M10.7 5h2.6',
  'M4 9.4a5.2 5.2 0 0 0 0 5.2M20 9.4a5.2 5.2 0 0 1 0 5.2',
  'M10.8 19.3h2.4',
]

function phoneIcon(doc: Document, size: number): SVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = doc.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.7')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  for (const d of PHONE_PATHS) {
    const path = doc.createElementNS(ns, 'path')
    path.setAttribute('d', d)
    svg.appendChild(path)
  }
  return svg
}

function ensureStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = LAUNCHER_CSS
  doc.head.appendChild(style)
}

/**
 * Reference approach: dsh-mobile-plugin (WNLUO) uses the settings.launcher
 * outlet as an anchor, inserts a real sibling into that flex row, and watches
 * for shell re-renders instead of absolutely positioning over other buttons.
 * We keep our admin-panel action, but use the same stable slot markers,
 * 28px hit target, 20px glyph and narrow-rail fallback.
 */
function createMobileLauncher(ctx: any) {
  return function MobileLauncher(props: { wide?: boolean }): React.ReactElement | null {
    const wide = props.wide !== false
    const [error, setError] = React.useState('')
    const [anchored, setAnchored] = React.useState(false)

    const open = React.useCallback(() => {
      setError('')
      try {
        ctx.sidebarRight.openTab(ADMIN_TAB_ID)
      } catch (e: any) {
        setError(String(e?.message || e || '未知错误'))
        try { window.open(ADMIN_URL, '_blank', 'noopener,noreferrer') } catch { /* surfaced through title and color */ }
      }
    }, [])

    React.useLayoutEffect(() => {
      if (!wide || typeof document === 'undefined') return undefined
      const doc = document
      ensureStyle(doc)
      let button: HTMLButtonElement | null = null
      let observer: MutationObserver | null = null
      let frame = 0
      let alive = true
      const label = error ? `打开手机配对管理失败：${error}` : '手机访问 · 移动端配对管理'
      const sync = () => {
        if (!button) return
        button.title = label
        button.setAttribute('aria-label', label)
        if (error) button.setAttribute('data-dshmw-error', '')
        else button.removeAttribute('data-dshmw-error')
      }
      const mount = (): boolean => {
        if (!alive) return false
        const outlet = doc.querySelector(ANCHOR)
        const row = outlet?.parentElement
        if (!outlet || !row || typeof row.insertBefore !== 'function') return false
        if (!button || !button.isConnected) {
          // Only remove imperatively mounted copies. The initial React rail
          // fallback also carries LAUNCHER_MARK while wide, and React must
          // remove that node itself during this state transition.
          for (const stale of Array.from(doc.querySelectorAll(`[${LAUNCHER_MARK}][data-dshm-dom]`))) stale.remove()
          button = doc.createElement('button')
          button.type = 'button'
          button.className = 'dshmw_footAction'
          button.setAttribute(LAUNCHER_MARK, '')
          button.setAttribute('data-dshm-dom', '')
          button.style.cssText = 'flex:0 0 28px;width:28px;height:28px;margin:0 2px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#66707b);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;box-sizing:border-box'
          button.appendChild(phoneIcon(doc, 20))
          button.addEventListener('click', open)
        }
        sync()
        // Sit directly after the account/launcher outlet as a normal flex
        // child. Re-check on DOM churn: the shell may rebuild this row.
        if (button.parentElement !== row || button.previousElementSibling !== outlet) row.insertBefore(button, outlet.nextSibling)
        return true
      }
      let attached = false
      try { attached = mount() } catch { attached = false }
      setAnchored(attached)
      const Observer = typeof window !== 'undefined' ? window.MutationObserver : undefined
      if (typeof Observer === 'function' && doc.body) {
        observer = new Observer(() => {
          if (frame !== 0) return
          frame = requestAnimationFrame(() => {
            frame = 0
            if (!alive) return
            try {
              const next = mount()
              if (next !== attached) { attached = next; setAnchored(next) }
            } catch { /* keep slot fallback if the shell DOM is mid-rebuild */ }
          })
        })
        observer.observe(doc.body, { childList: true, subtree: true })
      }
      return () => {
        alive = false
        if (observer) observer.disconnect()
        if (frame !== 0) cancelAnimationFrame(frame)
        if (button) { button.removeEventListener('click', open); button.remove() }
      }
    }, [wide, open, error])

    if (wide && anchored) return null
    // Collapsed rail (56px) or a future shell without the anchor: occupy the
    // public footer-action slot normally instead of disappearing.
    const label = error ? `打开手机配对管理失败：${error}` : '手机访问 · 移动端配对管理'
    return React.createElement('button', {
      type: 'button',
      [LAUNCHER_MARK]: '',
      title: label,
      'aria-label': label,
      onClick: open,
      className: 'dshmw_footActionRail',
      style: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 36, height: 36, margin: '2px 0', padding: 0, flex: 'none',
        border: 0, borderRadius: 10, background: 'transparent',
        color: error ? 'var(--dsw-alias-state-error-primary,#c2413b)' : 'var(--dsw-alias-label-secondary,#66707b)',
        cursor: 'pointer',
      },
    }, React.createElement('svg', {
      width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
    }, ...PHONE_PATHS.map((d, i) => React.createElement('path', { key: i, d }))))
  }
}

export const inject = ['slots', 'sidebarRight', 'sidebarRightTabs']

export function apply(ctx: any): void {
  const MobileLauncher = createMobileLauncher(ctx)
  // Own the right-sidebar tab kind so opening the admin console never depends
  // on the optional built-in browser provider being enabled in this profile.
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: ADMIN_TAB_ID, kind: ADMIN_TAB_ID, multiple: false, keepMounted: true,
    priority: 'extension', title: () => '手机访问',
  }), '@maplebytes/dsh-mobile-ui: rightbar tab type')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: ADMIN_TAB_ID,
  }, AdminBody)), '@maplebytes/dsh-mobile-ui: rightbar tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action', id: 'maplebytes-dsh-mobile-ui-admin', order: 30, label: '手机访问',
  }, MobileLauncher)), '@maplebytes/dsh-mobile-ui: footer launcher')
}
