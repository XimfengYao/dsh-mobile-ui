import type { ArtifactRefDto, TimelineItemDto } from '../contracts/protocol.ts'

/**
 * CHANGES/deliverable cards belong to one turn only. Once a new user message is
 * visible, or a newer assistant/tool/reasoning turn has started, artifacts from
 * older turns must not linger in the composer/chat view.
 */
export function artifactsForLatestTurn(artifacts: ArtifactRefDto[], items: TimelineItemDto[]): ArtifactRefDto[] {
  if (!artifacts.length || !items.length) return []
  // A newly displayed user bubble has no artifacts of its own yet; everything
  // currently cached was produced by an earlier turn or session.
  if (items.at(-1)?.kind === 'user') return []
  let latestTurn: number | undefined
  for (const item of items) {
    if (typeof item.turn === 'number' && Number.isFinite(item.turn) && (latestTurn === undefined || item.turn > latestTurn)) latestTurn = item.turn
  }
  if (latestTurn === undefined) return []
  return artifacts.filter((artifact) => artifact.turn === latestTurn)
}
