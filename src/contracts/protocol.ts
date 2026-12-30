/** Shared, transport-safe contracts between the Host service and the mobile PWA. */
export const API_PREFIX = '/api/v1'
export const PROTOCOL_VERSION = 1
export const DEFAULT_PORT = 32188
export const TICKET_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const DEVICE_COOKIE = '__Host-dshmw'
/** Browsers cap cookie lifetime; the Host rolls it forward on use. */
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60

export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'too_large'
  | 'unsupported'
  | 'unavailable'
  | 'timeout'
  | 'internal'

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; retryable?: boolean; details?: unknown }
}

export interface CapabilitySet {
  protocol: number
  hostVersion?: string
  /** Host features discovered from live DSH services. */
  host: Record<string, boolean>
  preview: Record<string, boolean>
}

export interface PairingTicketView {
  ticket: string
  url: string
  createdAt: number
  expiresAt: number
}

export interface DeviceView {
  id: string
  name: string
  createdAt: number
  lastSeenAt: number
  lastRefreshedAt: number
  userAgent?: string
  platform?: string
  /** Non-secret id of the single-use pairing ticket that created this device credential. */
  pairedByTicketId?: string
  current?: boolean
}

export interface AdminSettingsView {
  enabled: boolean
  port: number
  publicUrl: string
  ticketTtlDays: number
  localUrl: string
  running: boolean
  lastExternalSeenAt?: number
  dataDirectory: string
}

export interface ServerMeta {
  name: '@maplebytes/dsh-mobile-ui'
  version: string
  protocol: number
  authenticated: boolean
}

export type SessionPhase = 'idle' | 'running' | 'waiting' | 'unknown'

export interface SessionSummaryDto {
  id: string
  title: string
  updatedAt: number
  createdAt?: number
  cwd?: string
  workspaceId?: string
  workspaceName?: string
  running: boolean
  pending: ('approval' | 'question' | 'other')[]
  phase: SessionPhase
  unread?: boolean
  blank: boolean
  parentSessionId?: string
  origin?: string
  agentAvailable?: boolean
}

export interface WorkspaceDto {
  id: string
  name: string
  path?: string
  sessionIds?: string[]
  pinned?: boolean
  order?: number
}

export interface ModelSelectionDto {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface ModelOptionDto {
  provider: string
  providerName: string
  id: string
  name: string
  description?: string
  reasoningEfforts?: { id: string; name: string; description?: string }[]
  defaultEffort?: string
}

export interface ModelCatalogDto {
  default?: ModelSelectionDto
  groups: { id: string; name: string; models: ModelOptionDto[] }[]
  failures: { id: string; name: string; message: string }[]
}

export interface QueueItemDto {
  id: string
  placement: string
  text: string
  rpcId?: string
}

export interface PendingInteractionDto {
  id: string
  kind: 'question' | 'plan-review' | 'approval'
  sessionId?: string
  title: string
  questions?: QuestionDto[]
  current?: number
  /** Optional remaining wait deadline as epoch milliseconds. */
  deadlineAt?: number
  /** Plan or approval detail, possibly markdown. */
  detail?: string
  approveLabel?: string
  rejectLabel?: string
}

export interface QuestionDto {
  id: string
  header?: string
  question: string
  detail?: string
  multiSelect?: boolean
  options?: { label: string; description?: string; recommended?: boolean }[]
  intent?: 'question' | 'plan-review' | 'approval'
  approveLabel?: string
  rejectLabel?: string
  approveValue?: string
  rejectValue?: string
}

export type TimelineItemKind =
  | 'user'
  | 'assistant'
  | 'reasoning'
  | 'tool'
  | 'notice'
  | 'question'
  | 'artifact'
  | 'unknown'

export interface ToolItemDto {
  callId: string
  name: string
  arguments: string
  status: 'preparing' | 'running' | 'success' | 'error' | 'cancelled'
  resultPreview?: string
  resultIsError?: boolean
  images?: string[]
}

/** Immutable image attachment embedded in a user message or tool result. */
export interface TimelineImageDto {
  attachmentId: string
  mediaType: string
  bytes: number
  width: number
  height: number
  name?: string
  originalDimensions?: { width: number; height: number }
}

export interface TimelineItemDto {
  id: string
  kind: TimelineItemKind
  turn?: number
  step?: number
  time?: number
  seq?: number
  messageId?: string
  text?: string
  streaming?: boolean
  /** Tool-specific payload. */
  tool?: ToolItemDto
  /** Images attached to this message or returned by this tool, readable through /api/v1/attachments/:id. */
  images?: TimelineImageDto[]
  /** Reference to an artifact descriptor. */
  artifactId?: string
  status?: string
  title?: string
  meta?: Record<string, unknown>
}

export interface ArtifactRefDto {
  id: string
  source: 'presented' | 'changes' | 'inline'
  sessionId: string
  turn?: number
  seq?: number
  index?: number
  path: string
  name: string
  description?: string
  mime?: string
  category?: string
  bytes?: number
  added?: number
  removed?: number
  binary?: boolean
  unavailable?: boolean
  reason?: string
}

export interface TimelineStateDto {
  revision: number
  cursor: number
  running: boolean
  active: boolean
  queue: QueueItemDto[]
  pending: PendingInteractionDto[]
  todos?: { id: string; content: string; status: string }[]
  usage?: UsageDto
  goal?: { id?: string; text: string; status?: string; active?: boolean }
  planMode?: boolean
  model?: ModelSelectionDto
}

export interface UsageDto {
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  contextTokens?: number
  contextWindow?: number
  percent?: number
}

export interface TimelineSnapshotDto {
  sessionId: string
  title: string
  revision: number
  cursor: number
  hasMore: boolean
  /** Oldest durable event seq covered by this window; pass as `before` to load older history. */
  oldestSeq?: number
  items: TimelineItemDto[]
  state: TimelineStateDto
  artifacts: ArtifactRefDto[]
}

export type StreamFrame =
  | { type: 'snapshot'; data: TimelineSnapshotDto }
  | { type: 'patch'; revision: number; ops: TimelinePatch[] }
  | { type: 'state'; revision: number; state: TimelineStateDto }
  | { type: 'artifacts'; revision: number; artifacts: ArtifactRefDto[] }
  | { type: 'heartbeat'; at: number }
  | { type: 'error'; error: { code: ErrorCode; message: string } }

export type TimelinePatch =
  | { op: 'upsert'; item: TimelineItemDto }
  | { op: 'remove'; id: string }
  | { op: 'clear' }
  | { op: 'stream'; itemId: string; channel: 'text' | 'reasoning'; delta: string }
  | { op: 'tool-delta'; itemId: string; delta: string }
  | { op: 'set-meta'; id: string; meta: Record<string, unknown> }

export interface ArtifactManifestDto {
  artifact: ArtifactRefDto
  modes: { id: string; label: string; available: boolean; reason?: string }[]
  preferredMode?: string
  capabilities?: Record<string, unknown>
}

export interface ApiList<T> {
  items: T[]
}

export interface ConnectorGuide {
  publicUrl: string
  localUrl: string
  configured: boolean
  lastExternalSeenAt?: number
  snippet: string
}

/** Capabilities of the DSH voice-input service already enabled on the paired PC. */
export interface VoiceStatusDto {
  /** False when DSH has no experimental voice-input service mounted. */
  enabled: boolean
  /** True only while the selected provider can accept a recording without setup. */
  ready: boolean
  provider?: { id: string; name: string; location?: 'host-local' | 'cloud' }
  phase?: string
  language?: string
  maxDurationSeconds: number
  maxAudioBytes: number
}

export interface VoiceTranscriptionDto {
  ok: true
  text: string
  audioSeconds?: number
  inferenceSeconds?: number
}
