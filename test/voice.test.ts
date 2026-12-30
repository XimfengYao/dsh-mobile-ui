import test from 'node:test'
import assert from 'node:assert/strict'
import { DshAdapter, DshError } from '../src/host/dsh.ts'
import { appendTranscript, captureFailureText, encodePcm16Wav, formatRecordingTime, voiceNotReadyText, VoiceCaptureError, wavBase64 } from '../src/mobile/voice.ts'

function client(overrides: Record<string, unknown> = {}) {
  const calls: any[] = []
  const catalog = {
    providers: [{ id: 'sensevoice-local', name: 'SenseVoice 本地语音', location: 'host-local', languages: ['auto', 'zh'], preparation: { phase: 'standby' } }],
    selection: { mode: 'auto', providerId: 'sensevoice-local', language: 'zh' },
    maxDurationSeconds: 90,
    maxAudioBytes: 2 * 1024 * 1024,
    ...overrides,
  }
  const speechController = {
    catalog: () => catalog,
    transcribe: async (request: any, signal: AbortSignal) => {
      calls.push({ request, aborted: signal.aborted })
      return { text: '  请帮我整理周报。 ', audioSeconds: 1.25, inferenceSeconds: 0.4 }
    },
  }
  const adapter = new DshAdapter({ get: (name: string) => name === 'speechController' ? speechController : undefined })
  return { adapter, calls, catalog }
}

test('mobile voice entry mirrors whether the PC DSH voice-input service is mounted', async () => {
  const off = new DshAdapter({ get: () => undefined })
  assert.deepEqual(await off.voiceStatus(), { enabled: false, ready: false, maxDurationSeconds: 120, maxAudioBytes: 4 * 1024 * 1024 })
  assert.equal(off.capabilities().speechController, false)
  const { adapter } = client()
  assert.equal(adapter.capabilities().speechController, true)
  const status = await adapter.voiceStatus()
  assert.deepEqual(status, {
    enabled: true,
    ready: true,
    provider: { id: 'sensevoice-local', name: 'SenseVoice 本地语音', location: 'host-local' },
    phase: 'standby',
    language: 'zh',
    maxDurationSeconds: 90,
    maxAudioBytes: 2 * 1024 * 1024,
  })
})

test('only recordable provider phases are ready; an enabled but unprepared PC service stays visible', async () => {
  for (const phase of ['ready', 'standby', 'waking']) {
    const { adapter } = client({ providers: [{ id: 'sensevoice-local', name: 'Local', location: 'host-local', preparation: { phase } }] })
    assert.equal((await adapter.voiceStatus()).ready, true, phase)
  }
  for (const [phase, reason] of [['unprepared'], ['downloading'], ['checking'], ['loading'], ['cancelling'], ['unavailable'], ['failed']]) {
    const { adapter } = client({ providers: [{ id: 'sensevoice-local', name: 'Local', location: 'host-local', preparation: { phase, ...(reason ? { reason } : {}) } }] })
    const status = await adapter.voiceStatus()
    assert.equal(status.enabled, true, phase)
    assert.equal(status.ready, false, phase)
    assert.equal(status.phase, phase)
    assert.ok(voiceNotReadyText(status).includes('电脑端'))
  }
  const missing = client({ providers: [], selection: { mode: 'explicit', providerId: 'gone', language: 'auto' } }).adapter
  assert.deepEqual(await missing.voiceStatus(), { enabled: true, ready: false, phase: 'unavailable', language: 'auto', maxDurationSeconds: 90, maxAudioBytes: 2 * 1024 * 1024 })
  const failed = new DshAdapter({ get: (name: string) => name === 'speechController' ? { catalog: () => { throw new Error('discovery down') } } : undefined })
  assert.deepEqual(await failed.voiceStatus(), { enabled: true, ready: false, phase: 'failed', maxDurationSeconds: 120, maxAudioBytes: 4 * 1024 * 1024 })
})

test('speech status falls back to the speechToText registry snapshot for compatible hosts', async () => {
  const registry = { snapshot: () => ({ providers: [{ id: 'cloud', name: 'Cloud', location: 'cloud', languages: ['auto'] }], selection: { mode: 'auto', providerId: 'cloud', language: 'auto' } }) }
  const adapter = new DshAdapter({ get: (name: string) => name === 'speechToText' ? registry : undefined })
  const status = await adapter.voiceStatus()
  assert.equal(status.enabled, true)
  assert.equal(status.ready, true)
  assert.equal(status.provider?.location, 'cloud')
  assert.equal(status.maxDurationSeconds, 120)
})

test('transcription pins the PC selection and returns trimmed text and timing', async () => {
  const { adapter, calls } = client()
  const result = await adapter.transcribeVoice('UklGRg==', new AbortController().signal)
  assert.deepEqual(result, { ok: true, text: '请帮我整理周报。', audioSeconds: 1.25, inferenceSeconds: 0.4 })
  assert.deepEqual(calls[0].request, { audioBase64: 'UklGRg==', providerId: 'sensevoice-local', language: 'zh' })
  assert.equal(calls[0].aborted, false)
})

test('speech provider failures map to actionable mobile messages without leaking diagnostics', async () => {
  const fail = (code: string, details: unknown, message = 'internal diagnostic with secret-ish detail') => new DshAdapter({
    get: (name: string) => name === 'speechController' ? { catalog: () => ({ providers: [], selection: {} }), transcribe: async () => { throw Object.assign(new Error(message), { code, details }) } } : undefined,
  })
  const signal = new AbortController().signal
  const expectations: [string, string, number, string][] = [
    ['sign-in-required', 'voice/sign-in-required', 409, '登录 DeepSeek'],
    ['api-key-invalid', 'voice/api-key', 409, 'API Key'],
    ['rate-limited', 'voice/rate-limited', 429, '过于频繁'],
    ['quota-exceeded', 'voice/quota', 402, '额度不足'],
    ['service-unavailable', 'voice/unavailable', 503, '无法连接'],
    ['timeout', 'voice/timeout', 504, '超时'],
    ['service-error', 'voice/failed', 502, '失败'],
  ]
  for (const [failure, code, status, phrase] of expectations) {
    await assert.rejects(() => fail('speech/transcription-failed', { code: failure }).transcribeVoice('AA==', signal), (e: any) => {
      assert.ok(e instanceof DshError)
      assert.equal(e.code, code)
      assert.equal(e.status, status)
      assert.ok(e.message.includes(phrase), `${failure}: ${e.message}`)
      assert.ok(!e.message.includes('secret-ish'))
      return true
    })
  }
  await assert.rejects(() => fail('speech/invalid-audio', { reason: 'encoding-or-size' }).transcribeVoice('AA==', signal), (e: any) => e.status === 400 && e.code === 'voice/invalid-audio')
  await assert.rejects(() => fail('boom', {}).transcribeVoice('AA==', signal), (e: any) => e.status === 502 && e.code === 'voice/failed')
  await assert.rejects(() => new DshAdapter({ get: () => undefined }).transcribeVoice('AA==', signal), (e: any) => e.status === 409 && e.code === 'voice/disabled' && e.message.includes('语音'))
})

test('aborting a phone request cancels transcription as voice/cancelled', async () => {
  const abort = new AbortController()
  abort.abort()
  const adapter = new DshAdapter({
    get: (name: string) => name === 'speechController' ? { catalog: () => ({ providers: [], selection: {} }), transcribe: async (_r: unknown, signal: AbortSignal) => { if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'speech/cancelled' }); return { text: '' } } } : undefined,
  })
  await assert.rejects(() => adapter.transcribeVoice('AA==', abort.signal), (e: any) => e.code === 'voice/cancelled' && e.status === 409)
})

test('WAV encoder emits canonical 16 kHz mono PCM16 little-endian audio', () => {
  const bytes = encodePcm16Wav(new Float32Array([0, 1, -1, 0.5, -0.5, 2, -2]))
  const view = new DataView(bytes.buffer)
  const text = (start: number, len: number) => String.fromCharCode(...bytes.subarray(start, start + len))
  assert.equal(text(0, 4), 'RIFF')
  assert.equal(text(8, 4), 'WAVE')
  assert.equal(text(12, 4), 'fmt ')
  assert.equal(text(36, 4), 'data')
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 1)
  assert.equal(view.getUint32(24, true), 16000)
  assert.equal(view.getUint32(28, true), 32000)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(bytes.length, 44 + 7 * 2)
  assert.equal(view.getUint32(4, true), bytes.length - 8)
  assert.equal(view.getUint32(40, true), 14)
  const samples = Array.from({ length: 7 }, (_, i) => view.getInt16(44 + i * 2, true))
  assert.deepEqual(samples, [0, 32767, -32768, 16384, -16384, 32767, -32768])
})

test('speech is appended to the live draft without clobbering existing text', () => {
  assert.equal(appendTranscript('', '  你好。 '), '你好。')
  assert.equal(appendTranscript('   ', '你好'), '你好')
  assert.equal(appendTranscript('已有内容', '继续补充'), '已有内容 继续补充')
  assert.equal(appendTranscript('已有内容\n', '继续'), '已有内容\n继续')
  assert.equal(appendTranscript('keep me', '   '), 'keep me')
})

test('recording timer and local capture failures are phone-readable', () => {
  assert.equal(formatRecordingTime(0), '00:00')
  assert.equal(formatRecordingTime(999), '00:00')
  assert.equal(formatRecordingTime(61_000), '01:01')
  assert.match(captureFailureText(new VoiceCaptureError('permission')), /允许/)
  assert.match(captureFailureText(new VoiceCaptureError('unsupported')), /HTTPS/)
  assert.match(captureFailureText(new VoiceCaptureError('interrupted')), /中断/)
  assert.equal(captureFailureText(new VoiceCaptureError('cancelled')), '')
})

test('WAV base64 matches Node canonical encoding for a complete recording-sized buffer', () => {
  const bytes = Uint8Array.from({ length: 20_000 }, (_, i) => i % 251)
  assert.equal(wavBase64(bytes), Buffer.from(bytes).toString('base64'))
})
