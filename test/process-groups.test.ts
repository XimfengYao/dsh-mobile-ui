import test from 'node:test'
import assert from 'node:assert/strict'
import { groupTimelineItems, processGroupActive, processStepActive } from '../src/mobile/process-groups.ts'

const reasoning = (id: string, streaming: boolean) => ({ id, kind: 'reasoning', text: 'think', streaming } as any)
const tool = (id: string, status: any) => ({ id, kind: 'tool', tool: { callId: id, name: 'pwsh', arguments: '{}', status } } as any)
const assistant = (id: string, streaming = false) => ({ id, kind: 'assistant', text: 'answer', streaming } as any)
const user = (id: string) => ({ id, kind: 'user', text: 'do it' } as any)

test('consecutive thinking and tool calls become one collapsible process run between messages', () => {
  const segments = groupTimelineItems([user('u'), reasoning('r1', false), tool('t1', 'success'), reasoning('r2', false), tool('t2', 'success'), assistant('a')])
  assert.equal(segments.length, 3)
  assert.equal(segments[0]!.kind, 'item')
  assert.equal(segments[1]!.kind, 'process')
  assert.deepEqual(segments[1]!.kind === 'process' ? segments[1]!.items.map((item) => item.id) : [], ['r1', 't1', 'r2', 't2'])
  assert.equal(segments[2]!.kind === 'item' ? segments[2]!.item.id : '', 'a')
})

test('assistant/notice messages split runs; an empty timeline produces no groups', () => {
  const segments = groupTimelineItems([reasoning('r', false), assistant('a'), tool('t', 'success')])
  assert.deepEqual(segments.map((s) => s.kind), ['process', 'item', 'process'])
  assert.deepEqual(groupTimelineItems([]), [])
})

test('individual status and unified run status: active until the turn settles, then completed', () => {
  assert.equal(processStepActive(reasoning('r', true)), true)
  assert.equal(processStepActive(reasoning('r', false)), false)
  assert.equal(processStepActive(tool('t', 'running')), true)
  assert.equal(processStepActive(tool('t', 'preparing')), true)
  for (const done of ['success', 'error', 'cancelled'] as const) assert.equal(processStepActive(tool('t', done)), false)
  const steps = [reasoning('r', true), tool('t', 'running')]
  assert.equal(processGroupActive(steps, true, true), true)
  // Between two steps the session may still be running while the previous item has settled.
  const settled = [reasoning('r', false), tool('t', 'success')]
  assert.equal(processGroupActive(settled, true, true), true)
  // Once the turn is no longer running, the complete run collapses to 已完成.
  assert.equal(processGroupActive(settled, false, true), false)
  // A completed run before a final answer is complete even if that answer is still streaming.
  assert.equal(processGroupActive(settled, true, false), false)
})
