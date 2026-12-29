import test from 'node:test'
import assert from 'node:assert/strict'
import { artifactsForLatestTurn } from '../src/mobile/artifacts-scope.ts'

const artifact = (turn: number | undefined, source: 'presented' | 'changes' = 'changes', name = 'file') => ({ id: `${source}:${turn}:${name}`, source, sessionId: 's1', turn, path: `/w/${name}`, name } as any)
const assistant = (turn: number, kind: 'assistant' | 'tool' | 'reasoning' = 'assistant') => ({ id: `${kind}:${turn}`, kind, turn, text: 'x' } as any)

test('CHANGES only shows artifacts from the latest active/completed turn', () => {
  const oldChanges = artifact(29, 'changes', 'old.ts')
  const newChanges = artifact(30, 'changes', 'new.ts')
  const mixedNewTurn = artifactsForLatestTurn([oldChanges, newChanges], [assistant(29), assistant(30)])
  assert.deepEqual(mixedNewTurn.map((x) => x.name), ['new.ts'])
  const oldDeliverable = artifact(28, 'presented', 'report.pdf')
  assert.deepEqual(artifactsForLatestTurn([oldDeliverable, oldChanges], [assistant(29), assistant(30)]), [])
})

test('a new user bubble hides all previously cached artifacts until its own turn yields new ones', () => {
  const old = [artifact(29), artifact(29, 'presented', 'report.pdf')]
  assert.deepEqual(artifactsForLatestTurn(old, [assistant(29), { id: 'user:900', kind: 'user', text: '开始新对话' }]), [])
  assert.deepEqual(artifactsForLatestTurn(old, []), [])
  assert.deepEqual(artifactsForLatestTurn(old, [{ id: 'user:1', kind: 'user', text: '新会话' }]), [])
})

test('artifacts without a turn or from a future/unknown turn are never displayed', () => {
  const invalid = [artifact(undefined), artifact(31), artifact(29), artifact(30, 'changes', 'current.ts')]
  assert.deepEqual(artifactsForLatestTurn(invalid, [assistant(29), assistant(30)]).map((x) => x.name), ['current.ts'])
  assert.deepEqual(artifactsForLatestTurn([artifact(29)], [{ id: 'tool:no-turn', kind: 'tool', tool: { callId: 'c', name: 'x', arguments: '', status: 'success' } }]), [])
})
