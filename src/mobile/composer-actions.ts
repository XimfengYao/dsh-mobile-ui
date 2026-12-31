/** Pure composer interaction decisions shared with unit tests. */

export type ComposerPrimaryAction = 'send' | 'stop'

/**
 * The rightmost primary button is a single slot: while a turn runs it becomes
 * the stop control; otherwise it is Send. Draft/attachment state only disables
 * Send, never the ability to stop an active run.
 */
export function composerPrimaryAction(running: boolean): ComposerPrimaryAction {
  return running ? 'stop' : 'send'
}

/** Enter sends; Shift+Enter inserts a newline and IME composition never submits. */
export function isComposerSubmitKey(input: { key: string; shiftKey: boolean; isComposing: boolean }): boolean {
  return input.key === 'Enter' && !input.shiftKey && !input.isComposing
}
