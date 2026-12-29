import type { IncomingMessage, ServerResponse } from 'node:http'
import type { MobileWebServer } from './server.ts'

/** SSE transport for one followed DSH session. */
export async function handleStream(server: MobileWebServer, req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const match = /^\/api\/v1\/sessions\/([^/]+)\/stream$/.exec(url.pathname)
  if (!match || req.method !== 'GET' || !server.timelineEngine) return false
  const sessionId = decodeURIComponent(match[1]!)
  try {
    await server.timelineEngine.stream(server, req, res, sessionId)
  } catch (error) {
    if (!res.headersSent) server.sendError(res, error)
    else res.end()
  }
  return true
}
