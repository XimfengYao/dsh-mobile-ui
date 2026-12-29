export const COMPOSER_MIN_INPUT_HEIGHT = 24
export const COMPOSER_MAX_INPUT_HEIGHT = 420

export interface AutoGrowTextarea {
  style: { height: string; maxHeight: string; overflowY: string }
  scrollHeight: number
}

/**
 * Give the draft as much height as possible while retaining room for the
 * pinned header, composer chrome (feedback bar/toolbar/caption) and a readable
 * strip of chat, even when the soft keyboard shrinks the visual viewport.
 */
export function composerInputLimit(viewportHeight: number): number {
  const viewport = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 844
  return Math.max(120, Math.min(COMPOSER_MAX_INPUT_HEIGHT, Math.floor(viewport - 247)))
}

/**
 * Measure the full natural text height after React has committed the value.
 * Safari may keep the stale one-line inline height when a programmatic
 * optimize/undo replaces the controlled textarea value; measuring after the
 * commit and clearing the previous inline height fixes that clipping.
 */
export function fitComposerInput(textarea: AutoGrowTextarea, viewportHeight: number): { height: number; limit: number; natural: number; overflow: boolean } {
  const limit = composerInputLimit(viewportHeight)
  textarea.style.maxHeight = `${limit}px`
  textarea.style.height = 'auto'
  const natural = Math.max(COMPOSER_MIN_INPUT_HEIGHT, textarea.scrollHeight)
  const height = Math.min(limit, natural)
  textarea.style.height = `${height}px`
  const overflow = natural > limit
  textarea.style.overflowY = overflow ? 'auto' : 'hidden'
  return { height, limit, natural, overflow }
}
