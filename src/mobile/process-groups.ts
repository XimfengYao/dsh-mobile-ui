import type { TimelineItemDto } from '../contracts/protocol.ts'

export type TimelineSegment =
  | { kind: 'process'; items: TimelineItemDto[] }
  | { kind: 'item'; item: TimelineItemDto }

export function isTimelineProcess(item: TimelineItemDto): boolean {
  return item.kind === 'reasoning' || (item.kind === 'tool' && Boolean(item.tool))
}

/** Consecutive reasoning/tool steps form one collapsible run process. */
export function groupTimelineItems(items: TimelineItemDto[]): TimelineSegment[] {
  const segments: TimelineSegment[] = []
  let run: TimelineItemDto[] = []
  const flush = () => { if (run.length) { segments.push({ kind: 'process', items: run }); run = [] } }
  for (const item of items) {
    if (isTimelineProcess(item)) run.push(item)
    else { flush(); segments.push({ kind: 'item', item }) }
  }
  flush()
  return segments
}

export function processStepActive(item: TimelineItemDto): boolean {
  if (item.kind === 'reasoning') return item.streaming === true
  return item.kind === 'tool' && (item.tool?.status === 'running' || item.tool?.status === 'preparing')
}

/**
 * A contiguous process run is active while a child is active, or while it is
 * the latest timeline segment of a still-running turn (the gap between steps).
 * Once the turn finishes or answer text starts, the whole run is complete.
 */
export function processGroupActive(items: TimelineItemDto[], turnRunning: boolean, isLastSegment: boolean): boolean {
  return items.some(processStepActive) || (turnRunning && isLastSegment)
}
