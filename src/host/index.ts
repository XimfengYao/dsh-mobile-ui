import { AuthService } from './auth.ts'
import { ConfigStore } from './config.ts'
import { DshAdapter } from './dsh.ts'
import { MobileWebServer } from './server.ts'
import { handleApi } from './api.ts'
import { renderAdminPage } from './admin-page.ts'
import { InteractionBridge } from './interactions.ts'
import { TimelineEngine } from './timeline.ts'
import { ArtifactService } from './artifacts.ts'


export const name = '@maplebytes/dsh-mobile-ui'

interface HostContext {
  get(name: string): unknown
  effect(callback: () => (() => void | Promise<void>)): void
  inject?(deps: string[], callback: (ctx: HostContext) => void): void
  logger?: { info?(...args: unknown[]): void; warn?(...args: unknown[]): void; error?(...args: unknown[]): void }
}

/**
 * DSH Host entry. All resources are owned by apply()'s effect and released when
 * the plugin row is disabled, reloaded, or the Host shuts down.
 */
export function apply(ctx: HostContext, rawConfig: Record<string, unknown> = {}): void {
  const configStore = new ConfigStore(process.env, rawConfig)
  const cfg = configStore.get()
  if (!cfg.enabled) return
  const auth = new AuthService(cfg.dataDir)
  const dsh = new DshAdapter(ctx)
  const interactions = new InteractionBridge()
  interactions.install(ctx as any)
  const timeline = new TimelineEngine(dsh, interactions)
  const serverRef: { current?: MobileWebServer } = {}
  const server = new MobileWebServer(auth, configStore, dsh, {
    adminPage: renderAdminPage,
  })
  server.interactions = interactions
  server.timelineEngine = timeline
  server.artifactService = new ArtifactService(dsh)
  serverRef.current = server
  server.attachApi((req, res, url, _auth, _dsh) => handleApi(server, req, res, url))
  ctx.effect(() => {
    void server.start().then(
      () => ctx.logger?.info?.(`[@maplebytes/dsh-mobile-ui] listening on http://127.0.0.1:${cfg.port}`),
      (error: unknown) => ctx.logger?.error?.(`[@maplebytes/dsh-mobile-ui] failed to start: ${error instanceof Error ? error.message : String(error)}`),
    )
    return async () => { await server.stop() }
  })
}

export default { name, apply }
