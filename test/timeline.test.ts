import test from 'node:test'
import assert from 'node:assert/strict'
import { TimelineReducer, buildState } from '../src/host/timeline.ts'

test('only human user messages become bubbles; runtime context is hidden', () => {
  const r = new TimelineReducer()
  const text = [{ type: 'text', text: '你好' }]
  r.handleEvent({ type: 'user/message', seq: 1, time: 10, data: { id: 'm1', role: 'user', content: text, source: { kind: 'runtime-context' } } })
  r.handleEvent({ type: 'user/message', seq: 2, time: 11, data: { id: 'm2', role: 'user', content: text, source: { kind: 'user' } } })
  assert.equal(r.items.length, 1)
  assert.equal(r.items[0]!.kind, 'user')
  assert.equal(r.items[0]!.text, '你好')
})

test('assistant final settles streaming attempt and keeps reasoning separate', () => {
  const r = new TimelineReducer()
  r.handleStreamFrame({ type: 'start', attemptId: 'a1', turn: 1, step: 1 })
  let out = r.handleStreamFrame({ type: 'chunk', attemptId: 'a1', chunk: { type: 'block-start', index: 0, blockType: 'reasoning' } })
  out = r.handleStreamFrame({ type: 'chunk', attemptId: 'a1', chunk: { type: 'reasoning-delta', index: 0, text: '先想' } })
  assert.equal(out.ops.at(-1)?.op, 'stream')
  out = r.handleStreamFrame({ type: 'chunk', attemptId: 'a1', chunk: { type: 'reasoning-delta', index: 0, text: '再答' } })
  assert.equal(r.items[0]!.text, '先想再答')
  out = r.handleEvent({ type: 'assistant/message', seq: 5, time: 100, data: { turn: 1, step: 1, message: { id: 'a', content: [{ type: 'reasoning', text: '想清楚了' }, { type: 'text', text: '答案是 **42**' }, { type: 'tool-call', id: 't', name: 'read', arguments: '{}' }] } } })
  assert.equal(r.items.some((x) => x.kind === 'assistant' && x.streaming), false)
  assert.equal(r.items.filter((x) => x.kind === 'assistant').length, 1)
  assert.equal(r.items.filter((x) => x.kind === 'reasoning').length, 1)
  assert.equal(r.items.find((x) => x.kind === 'assistant')?.text, '答案是 **42**')
  assert.ok(out.ops.some((x) => x.op === 'remove'))
})

test('tool call and result correlate by callId and error is preserved', () => {
  const r = new TimelineReducer()
  r.handleEvent({ type: 'tool/call', seq: 1, time: 1, data: { turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{"command":"echo ok"}' } })
  r.handleEvent({ type: 'tool/result', seq: 2, time: 2, data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: true, content: [{ type: 'text', text: 'boom' }] } } })
  assert.equal(r.items.length, 1)
  assert.equal(r.items[0]!.tool?.status, 'error')
  assert.equal(r.items[0]!.tool?.resultPreview, 'boom')
})

test('turn error produces a recoverable notice and closes unfinished tools', () => {
  const r = new TimelineReducer()
  r.handleEvent({ type: 'tool/call', seq: 1, time: 1, data: { turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{}' } })
  r.handleEvent({ type: 'turn/end', seq: 2, time: 2, data: { turn: 1, reason: { kind: 'error', error: { message: 'no key' } } } })
  assert.equal(r.items.find((x) => x.kind === 'tool')?.tool?.status, 'error')
  assert.equal(r.items.find((x) => x.kind === 'notice')?.text, 'no key')
})

test('history snapshot restores durable items deterministically', () => {
  const r = new TimelineReducer()
  r.loadSnapshot([{ type: 'event', event: { type: 'user/message', seq: 1, time: 1, data: { id: 'u', content: [{ type: 'text', text: 'hi' }], source: { kind: 'user' } } } }])
  assert.deepEqual(r.items.map((x) => x.kind), ['user'])
})

test('rc2 raw goal phase and token totals map to mobile state', () => {
  const state = buildState({
    goal: { current: { goal: { id: 'g1', objective: '长期目标', phase: 'paused', maxGoalRounds: 256 }, roundsStarted: 2 } },
    tokenUsage: { totals: { uncachedInputTokens: 1200, outputTokens: 340, cacheReadTokens: 500, cacheWriteTokens: 0 }, last: null },
    contextPressure: { surfaceTokens: 2040, contextWindow: 100000 },
  }, { active: true, running: false }, [])
  assert.equal(state.goal?.text, '长期目标')
  assert.equal(state.goal?.status, 'paused')
  assert.equal(state.goal?.active, false)
  assert.equal(state.usage?.inputTokens, 1200)
  assert.equal(state.usage?.outputTokens, 340)
  assert.equal(state.usage?.cacheReadTokens, 500)
  assert.equal(state.usage?.percent, 2)
})

test('normalized rc2 projections provide context pressure from contextBreakdown', () => {
  const state = buildState({
    tokenUsage: { uncachedInputTokens: 12, outputTokens: 34, cacheReadTokens: 56 },
    contextPressure: { contextWindow: 1048576 },
    contextBreakdown: { surfaceTokens: 4096 },
    goal: { goal: { id: 'g2', objective: '交付', phase: 'active' }, roundsStarted: 0 },
  }, { active: true, running: false }, [])
  assert.equal(state.usage?.contextTokens, 4096)
  assert.equal(state.usage?.percent, 0)
  assert.equal(state.goal?.active, true)
  assert.equal(state.goal?.status, 'active')
})

test('normalized rc2 breakdown exposes component sums when totals are omitted', () => {
  const state = buildState({
    tokenUsage: { uncachedInputTokens: 12, outputTokens: 34, cacheReadTokens: 56 },
    contextPressure: { contextWindow: 1048576 },
    contextBreakdown: { systemTokens: 1647, toolsTokens: 8252, messageTokens: 2526 },
  }, { active: false, running: false }, [])
  assert.equal(state.usage?.contextTokens, 12425)
  assert.equal(state.usage?.percent, 1)
})

test('experimental Timeline task trees expose a mobile checklist with normalized statuses', () => {
  const state = buildState({
    timeline: { view: { trees: [{ id: 'tree-1', title: '发布', tasks: [
      { id: 'build', title: '完成构建', status: 'done' },
      { id: 'device', title: '真机验收', status: 'active' },
      { id: 'docs', title: '整理文档', status: 'pending' },
    ] }] } },
    todos: null,
  }, { active: true, running: false }, [])
  assert.deepEqual(state.todos, [
    { id: 'tree-1:build', content: '完成构建', status: 'completed' },
    { id: 'tree-1:device', content: '真机验收', status: 'in_progress' },
    { id: 'tree-1:docs', content: '整理文档', status: 'pending' },
  ])
})
