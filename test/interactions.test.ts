import test from 'node:test'
import assert from 'node:assert/strict'
import { InteractionBridge } from '../src/host/interactions.ts'

function bridgeWithFakeCtx() {
  const handlers = new Map<string, (...args: any[]) => any>()
  const bridge = new InteractionBridge()
  bridge.install({ on(name: string, listener: (...args: any[]) => any) { handlers.set(name, listener) } })
  return { bridge, handlers }
}
const approvalRequest = {
  agent: { id: 'session-a' },
  toolName: 'pwsh',
  callId: 'tool:call_1',
  reason: '需要写入工作区测试文件',
  displayReason: { zh: '允许这条命令修改工作区吗？', en: 'Allow this command?' },
}

test('native approval is mirrored with tool context and mobile answer wins race', async () => {
  const { bridge, handlers } = bridgeWithFakeCtx()
  const unwatch = bridge.watch('session-a')
  const approve = handlers.get('approval/request')!
  const outcome = approve(approvalRequest, () => new Promise((resolve) => setTimeout(() => resolve('rejected'), 100)))
  const pending = bridge.pendingFor('session-a')
  assert.equal(pending.length, 1)
  assert.equal(pending[0]!.kind, 'approval')
  assert.equal(pending[0]!.id, 'approval:tool:call_1')
  assert.equal(pending[0]!.questions?.[0]!.question, '允许这条命令修改工作区吗？')
  assert.match(pending[0]!.questions?.[0]!.detail ?? '', /pwsh/)
  assert.match(pending[0]!.questions?.[0]!.detail ?? '', /需要写入工作区测试文件/)
  assert.equal(bridge.respond('session-a', pending[0]!.id, [{ id: 'tool:call_1', selected: ['允许一次'] }]), true)
  assert.equal(await outcome, 'allowed-once')
  assert.equal(bridge.pendingFor('session-a').length, 0)
  // Duplicate answer is rejected and cannot settle another request.
  assert.equal(bridge.respond('session-a', pending[0]!.id, [{ id: 'tool:call_1', selected: ['拒绝'] }]), false)
  unwatch()
})

test('rejection and desktop-first settlement both converge', async () => {
  const { bridge, handlers } = bridgeWithFakeCtx()
  const unwatch = bridge.watch('session-a')
  const approve = handlers.get('approval/request')!
  const first = approve(approvalRequest, () => new Promise((resolve) => setTimeout(() => resolve('cancelled'), 100)))
  assert.equal(bridge.respond('session-a', 'approval:tool:call_1', [{ id: 'tool:call_1', selected: ['rejected'] }]), true)
  assert.equal(await first, 'rejected')
  const second = approve({ ...approvalRequest, callId: 'tool:call_2' }, async () => 'allowed-once')
  assert.equal(await second, 'allowed-once')
  assert.equal(bridge.pendingFor('session-a').length, 0)
  invalid: {
    const third = approve({ ...approvalRequest, callId: 'tool:call_3' }, () => new Promise((resolve) => setTimeout(() => resolve('cancelled'), 100)))
    assert.equal(bridge.respond('session-a', 'approval:tool:call_3', [{ id: 'tool:call_3', selected: ['something-else'] }]), false)
    assert.equal(bridge.pendingFor('session-a').length, 1)
    assert.equal(bridge.respond('session-a', 'approval:tool:call_3', [{ id: 'tool:call_3', selected: ['rejected'] }]), true)
    assert.equal(await third, 'rejected')
    break invalid
  }
  unwatch()
})

test('without a mobile viewer the bridge is completely transparent', async () => {
  const { bridge, handlers } = bridgeWithFakeCtx()
  const outcome = await handlers.get('approval/request')!(approvalRequest, async () => 'rejected')
  assert.equal(outcome, 'rejected')
  assert.equal(bridge.allPending().length, 0)
})

test('ask_user_question mirror still accepts structured answers', async () => {
  const { bridge, handlers } = bridgeWithFakeCtx()
  const unwatch = bridge.watch('session-a')
  const request = { agent: { id: 'session-a' }, wait: { callId: 'q1' }, questions: [{ id: 'pick', question: '选择颜色', options: [{ label: '蓝' }, { label: '红' }] }] }
  const answerPromise = handlers.get('user-questions/request')!(request, () => new Promise((resolve) => setTimeout(() => resolve({ answers: [] }), 100)))
  assert.equal(bridge.respond('session-a', 'q1', [{ id: 'pick', selected: ['蓝'] }]), true)
  assert.deepEqual(await answerPromise, { answers: [{ id: 'pick', selected: ['蓝'] }] })
  unwatch()
})
