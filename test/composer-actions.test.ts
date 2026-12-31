import test from 'node:test'
import assert from 'node:assert/strict'
import { composerPrimaryAction, isComposerSubmitKey } from '../src/mobile/composer-actions.ts'

test('the rightmost primary control morphs from Send to Stop while a run is active', () => {
  assert.equal(composerPrimaryAction(false), 'send')
  assert.equal(composerPrimaryAction(true), 'stop')
})

test('Enter submits the composer, while Shift+Enter and IME composition do not', () => {
  assert.equal(isComposerSubmitKey({ key: 'Enter', shiftKey: false, isComposing: false }), true)
  assert.equal(isComposerSubmitKey({ key: 'Enter', shiftKey: true, isComposing: false }), false)
  assert.equal(isComposerSubmitKey({ key: 'Enter', shiftKey: false, isComposing: true }), false)
  assert.equal(isComposerSubmitKey({ key: 'a', shiftKey: false, isComposing: false }), false)
})
