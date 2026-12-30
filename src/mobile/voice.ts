/**
 * Mobile microphone capture for the PC's DSH speech-to-text service.
 *
 * DSH accepts canonical 16 kHz mono PCM16 WAV. Phones do not record that
 * container natively, so we capture with MediaRecorder, decode locally with
 * Web Audio, render into a 16 kHz mono OfflineAudioContext and encode the WAV
 * here. Capture/resampling follow the DSH client-ui-voice-input approach
 * (MIT, Copyright (c) 2026 DeepSeek); this implementation is maintained here
 * for the standalone PWA. No audio leaves the device until transcribeVoice().
 */

export type VoiceCaptureFailure = 'unsupported' | 'permission' | 'missing-device' | 'busy' | 'interrupted' | 'empty' | 'cancelled' | 'failed'

export class VoiceCaptureError extends Error {
  constructor(readonly kind: VoiceCaptureFailure, message: string = kind) {
    super(message)
    this.name = 'VoiceCaptureError'
  }
}

/** Encode normalized mono samples as the WAV accepted by DSH's speech provider registry. */
export function encodePcm16Wav(samples: Float32Array, sampleRate = 16000): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const ascii = (at: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i) }
  ascii(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0))
    view.setInt16(44 + i * 2, Math.round(clamped * (clamped < 0 ? 32768 : 32767)), true)
  }
  return bytes
}

/** Encode bytes as canonical base64 (no data-URL prefix) without huge spread calls. */
export function wavBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  }
  return btoa(binary)
}

/** Insert recognized text after the user's live draft; an empty draft becomes just the speech. */
export function appendTranscript(draft: string, transcript: string): string {
  const spoken = transcript.trim()
  if (!spoken) return draft
  if (!draft.trim()) return spoken
  return draft + (/[\s\u3000]$/.test(draft) ? '' : ' ') + spoken
}

export function formatRecordingTime(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

type AudioContextCtor = typeof AudioContext

function audioContextCtor(): AudioContextCtor | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as typeof window & { webkitAudioContext?: AudioContextCtor }
  return w.AudioContext ?? w.webkitAudioContext
}

/**
 * One microphone session. Audio stays local through stop(); the caller sends
 * the returned WAV to the authenticated Host for transcription.
 */
export class VoiceRecorder {
  private stream: MediaStream | undefined
  private recorder: MediaRecorder | undefined
  private context: AudioContext | undefined
  private chunks: Blob[] = []
  private released = false
  private stopping = false
  private interruptionNotified = false
  private startsAt = 0
  private releasePromise: Promise<void> | undefined

  /** Request a microphone and start collecting audio. Call from a user gesture. */
  async start(onInterrupted?: (error: VoiceCaptureError) => void): Promise<void> {
    const media = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices
    const Recorder = typeof MediaRecorder === 'undefined' ? undefined : MediaRecorder
    const Context = audioContextCtor()
    if (!media?.getUserMedia || !Recorder || !Context) throw new VoiceCaptureError('unsupported')
    let stream: MediaStream
    try {
      stream = await media.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      })
    } catch (error) {
      if (this.released) throw new VoiceCaptureError('cancelled')
      const name = (error as { name?: string })?.name ?? ''
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new VoiceCaptureError('permission')
      if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') throw new VoiceCaptureError('missing-device')
      if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') throw new VoiceCaptureError('busy')
      throw new VoiceCaptureError('failed', error instanceof Error ? error.message : String(error))
    }
    if (this.released) {
      stream.getTracks().forEach((track) => track.stop())
      throw new VoiceCaptureError('cancelled')
    }
    this.stream = stream
    try {
      this.context = new Context()
      // Some mobile browsers open AudioContext suspended; decoding still works.
      void this.context.resume().catch(() => undefined)
      const recorder = new Recorder(stream)
      this.recorder = recorder
      recorder.ondataavailable = (event) => { if (!this.released && event.data.size > 0) this.chunks.push(event.data) }
      recorder.onerror = () => this.notifyInterrupted(onInterrupted)
      for (const track of stream.getAudioTracks()) {
        track.addEventListener('ended', () => {
          if (!this.released) this.notifyInterrupted(onInterrupted)
        }, { once: true })
      }
      recorder.start(250)
      this.startsAt = performance.now()
    } catch (error) {
      await this.dispose()
      if (error instanceof VoiceCaptureError) throw error
      throw new VoiceCaptureError('failed', error instanceof Error ? error.message : String(error))
    }
  }

  elapsedMs(): number {
    return this.startsAt ? Math.max(0, performance.now() - this.startsAt) : 0
  }

  private notifyInterrupted(onInterrupted?: (error: VoiceCaptureError) => void): void {
    if (this.released || this.stopping || this.interruptionNotified) return
    this.interruptionNotified = true
    void this.dispose()
    onInterrupted?.(new VoiceCaptureError('interrupted'))
  }

  /** Stop capture and return the resampled WAV. Overshoot is truncated to the Host limit. */
  async stop(maxDurationSeconds: number): Promise<Uint8Array<ArrayBuffer>> {
    const recorder = this.recorder
    const context = this.context
    if (!recorder || !context || this.released || recorder.state === 'inactive') {
      await this.dispose()
      throw new VoiceCaptureError('empty')
    }
    this.stopping = true
    try {
      if (recorder.state === 'recording') {
        const settled = new Promise<void>((resolve, reject) => {
          recorder.onstop = () => resolve()
          recorder.onerror = () => reject(new VoiceCaptureError('failed'))
        })
        recorder.stop()
        await settled
      }
      this.stream?.getTracks().forEach((track) => track.stop())
      const type = recorder.mimeType || this.chunks[0]?.type || 'audio/webm'
      const blob = new Blob(this.chunks, { type })
      if (blob.size === 0) throw new VoiceCaptureError('empty')
      const decoded = await context.decodeAudioData(await blob.arrayBuffer())
      if (!Number.isFinite(decoded.duration) || decoded.duration <= 0) throw new VoiceCaptureError('empty')
      const seconds = Math.min(decoded.duration, maxDurationSeconds)
      const frames = Math.max(1, Math.floor(seconds * 16000))
      const offline = new OfflineAudioContext(1, frames, 16000)
      const source = offline.createBufferSource()
      source.buffer = decoded
      source.connect(offline.destination)
      source.start()
      const rendered = await offline.startRendering()
      return encodePcm16Wav(rendered.getChannelData(0), 16000)
    } catch (error) {
      if (error instanceof VoiceCaptureError) throw error
      throw new VoiceCaptureError('failed', error instanceof Error ? error.message : String(error))
    } finally {
      await this.dispose()
    }
  }

  /** Release microphone tracks and discard the recording. Safe to call repeatedly. */
  dispose(): Promise<void> {
    if (!this.releasePromise) {
      this.released = true
      this.releasePromise = (async () => {
        const recorder = this.recorder
        this.recorder = undefined
        if (recorder) {
          recorder.ondataavailable = null
          try { if (recorder.state !== 'inactive') recorder.stop() } catch { /* already stopped */ }
        }
        for (const track of this.stream?.getTracks() ?? []) {
          track.onended = null
          try { track.stop() } catch { /* already stopped */ }
        }
        this.stream = undefined
        this.chunks = []
        const context = this.context
        this.context = undefined
        if (context && context.state !== 'closed') {
          try { await context.close() } catch { /* context may already be closed */ }
        }
      })()
    }
    return this.releasePromise
  }
}

/** Localized messages for capture failures; callers show these as actionable feedback. */
export function captureFailureText(error: unknown): string {
  const kind = error instanceof VoiceCaptureError ? error.kind : (error as { name?: string })?.name === 'NotAllowedError' ? 'permission' : 'failed'
  switch (kind) {
    case 'unsupported': return '当前浏览器或网络环境不支持麦克风录音，请使用 HTTPS（localhost 除外）并升级浏览器后重试'
    case 'permission': return '未获得麦克风权限，请在浏览器或系统设置中允许后重试'
    case 'missing-device': return '没有找到可用的麦克风，请检查设备后重试'
    case 'busy': return '麦克风正被其他应用占用，请关闭后重试'
    case 'interrupted': return '麦克风连接中断，请检查设备后重试'
    case 'empty': return '没有录到语音，请靠近麦克风后重试'
    case 'cancelled': return ''
    default: return '无法读取麦克风录音，请重试或换一个浏览器'
  }
}

/** Explain why an enabled PC voice service cannot accept a recording yet. */
export function voiceNotReadyText(status: { phase?: string }): string {
  switch (status.phase) {
    case 'unavailable': return '电脑端已开启语音输入，但识别服务尚未登录或不可用；请先在 DSH 电脑端完成准备'
    case 'failed': return '电脑端已开启语音输入，但识别服务准备失败；请在 DSH 电脑端检查后重试'
    case 'downloading': return '电脑端语音模型正在下载，请稍后在 DSH 电脑端确认就绪后重试'
    case 'checking':
    case 'loading':
    case 'waking': return '电脑端语音识别正在加载，请稍后重试'
    case 'unprepared': return '电脑端语音模型尚未准备，请先在 DSH 电脑端完成语音设置'
    default: return '电脑端语音识别暂时不可用，请先在 DSH 电脑端确认语音输入已就绪'
  }
}
