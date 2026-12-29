# DeepSeek Harness Compatibility

`@maplebytes/dsh-mobile-ui` declares `engines.dsh: ">=0.2.0-rc.1"` so installations on the 0.2 release line are not rejected. The declared range is not a claim that every optional DSH subsystem exists in every release; optional features are capability-probed and report a clear unavailable state when the host does not provide them.

## Runtime matrix

| Host | Status | Evidence |
|---|---|---|
| DSH `0.2.0-rc.1` (lowest declared) | Supported — core mobile flow and version-specific fallbacks verified | Installed packaged `0.7.3` into a fresh isolated `0.2.0-rc.1` profile and launched its real `dsh web`; see below |
| DSH `0.3.0-rc.2` | Supported — full development/acceptance baseline | Existing suite, browser flows and packaged isolated install |
| Later DSH versions in `>=0.2.0-rc.1` | Allowed by the declared range; optional host services are detected at runtime | Future breaking API changes may require a new adapter; report with DSH version and logs |

## What was exercised on DSH 0.2.0-rc.1

Using the packaged tgz in a clean isolated DSH home, with its real `dsh web` server and browser session:

- Plugin installed, enabled and started; `/healthz` returned `@maplebytes/dsh-mobile-ui` `0.7.3`.
- Pairing ticket creation/redemption, cookie authentication, home workspace grouping and session list worked.
- Mobile PWA showed the branded home, chat screen and active model chip without page errors or bad responses.
- Created a session, renamed it, sent a prompt that was accepted for queueing, and cancelled it. (`fork` on a blank session correctly reports no completed turn to fork; this is domain validation, not a version failure.)
- Read the live model catalog using `sessionController.modelCatalog()` (the 0.2.x location) and opened the mobile model picker showing the host's real model names (`DeepSeek-V41-Flash`, `DeepSeek-V4-Pro` in the test deployment). Selecting an advertised model succeeded.
- Registered a real temporary directory as a workspace, renamed its display title, listed it and removed the registration; the directory was not deleted.
- Listed the session workspace, read `package.json` as source preview, resolved a local Markdown link and returned raw `LICENSE` content.
- Commands and `@` file references returned host data; jobs/subagents returned empty lists on a blank session.
- Prompt editor reached the configured `llm.stream` route using the 0.2.x default-model service. The clean test profile had no model provider API key, so the expected provider credential error surfaced; live generated output on 0.2.0-rc.1 was not exercised in that clean profile.

## Compatibility adaptations

- **Model catalog:** DSH 0.3 exposes `modelController.catalog()`. DSH 0.2.x exposes the equivalent catalog at `sessionController.modelCatalog()`. The adapter prefers `modelController` when present and otherwise calls the legacy session-controller method, normalizing both into one DTO.
- **Workspace files:** DSH 0.3 uses `workspaceFiles.scopeOf(sessionId)`. DSH 0.2.x `workspaceFiles.{list,stat,read,readBytes}` accept a `{ sessionId, workspaceRoot }` scope object. The adapter builds that scope from the session's durable `cwd` without activating an agent. Symlink/workspace containment checks remain in front of all reads.
- **Workspace management:** Both generations accept the same `workspaceController.create/rename/delete` requests. DSH 0.2.x returns `workspaceId`/`title` projections; the adapter already normalizes them to `id`/`name`.
- **Llm and default model:** Both generations expose `agentDefaultModel.currentSelection()` and a compatible `llm.stream` request shape used by the auxiliary prompt editor.
- **Optional features:** Missing services such as `officeKit`, `modelController`, or other newer-only modules do not prevent startup. Their endpoints return an unavailable error or an empty optional list; core chat requires only the session controller and supporting services present in the host.

## Deployment-specific behavior and limits

- Session full-text search availability depends on the host's session-query index configuration. A 0.2.0-rc.1 deployment with its query index disabled returns a search error; ordinary title listing and opening sessions remain available.
- Actual model replies, title generation, prompt optimization output and tool execution require the user's configured provider credentials and tools. The isolated clean compatibility profile intentionally had no provider API key, so it validates routing/API acceptance rather than external model generation.
- Newer optional services (for example workspace change snapshots or Office rendering) depend on the host version and installed modules; unavailable optional data degrades to empty/unavailable rather than blocking core mobile access.

## Reporting a compatibility regression

Include DSH version, operating system, Node.js version, the affected mobile endpoint or screen, and redacted server/browser logs. Never include pairing tickets, cookies, model API keys, Cloudflare tokens or private conversation content. Contact **987846224@qq.com**.
