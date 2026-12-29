import test from 'node:test'
import assert from 'node:assert/strict'
import { COMPOSER_MAX_INPUT_HEIGHT, composerInputLimit, fitComposerInput } from '../src/mobile/composer-size.ts'

function textarea(scrollHeight: number) {
  return { style: { height: '28px', maxHeight: '148px', overflowY: 'auto' }, scrollHeight }
}

test('composer input height reserves room for keyboard chrome while allowing long optimized drafts to show fully', () => {
  assert.equal(COMPOSER_MAX_INPUT_HEIGHT, 420)
  assert.equal(composerInputLimit(844), 420)
  assert.equal(composerInputLimit(667), 420)
  assert.equal(composerInputLimit(560), 313)
  assert.equal(composerInputLimit(480), 233)
  assert.equal(composerInputLimit(360), 120)
  assert.equal(composerInputLimit(200), 120)
  assert.equal(composerInputLimit(Number.NaN), 420)
})

test('a programmatically replaced longer optimized draft clears stale inline height and shows every line', () => {
  const ta = textarea(192) // e.g. 8 lines after optimization, old inline height was one line
  const result = fitComposerInput(ta, 560)
  assert.deepEqual(result, { height: 192, limit: 313, natural: 192, overflow: false })
  assert.equal(ta.style.height, '192px')
  assert.equal(ta.style.maxHeight, '313px')
  assert.equal(ta.style.overflowY, 'hidden')
})

test('undo restoring an even longer original draft also grows to its full natural height', () => {
  const ta = textarea(298)
  const result = fitComposerInput(ta, 560)
  assert.equal(result.overflow, false)
  assert.equal(result.height, 298)
  assert.equal(ta.style.height, '298px')
  assert.equal(ta.style.overflowY, 'hidden')
})

test('extremely long drafts are capped to avoid covering the chat, with internal scrolling only then', () => {
  const ta = textarea(900)
  const result = fitComposerInput(ta, 560)
  assert.deepEqual(result, { height: 313, limit: 313, natural: 900, overflow: true })
  assert.equal(ta.style.height, '313px')
  assert.equal(ta.style.overflowY, 'auto')
  // A later short draft max-height expands again after the keyboard closes or text is undone.
  ta.scrollHeight = 156
  const next = fitComposerInput(ta, 844)
  assert.equal(next.height, 156)
  assert.equal(ta.style.maxHeight, '420px')
  assert.equal(ta.style.overflowY, 'hidden')
})

test('natural height is clamped to the 24px minimum for an empty textarea', () => {
  const ta = textarea(0)
  const result = fitComposerInput(ta, 844)
  assert.equal(result.height, 24)
  assert.equal(ta.style.height, '24px')
})
