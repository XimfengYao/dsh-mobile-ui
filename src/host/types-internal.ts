/** Extra host-only aliases; shared DTOs live in contracts/protocol.ts. */
export type {
  ArtifactRefDto,
  ModelCatalogDto,
  ModelSelectionDto,
  SessionSummaryDto,
  TimelineImageDto,
  VoiceStatusDto,
  VoiceTranscriptionDto,
} from '../contracts/protocol.ts'

export type SessionPendingInteraction = 'approval' | 'question' | 'other'
