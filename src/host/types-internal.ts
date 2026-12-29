/** Extra host-only aliases; shared DTOs live in contracts/protocol.ts. */
export type {
  ArtifactRefDto,
  ModelCatalogDto,
  ModelSelectionDto,
  SessionSummaryDto,
  TimelineImageDto,
} from '../contracts/protocol.ts'

export type SessionPendingInteraction = 'approval' | 'question' | 'other'
