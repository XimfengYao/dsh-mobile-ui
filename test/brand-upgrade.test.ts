import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dataDirectory } from '../src/host/util.ts'

test('branded data directory migrates the private v0.7.2 storage once without losing paired devices', () => {
  const home = mkdtempSync(join(tmpdir(), 'maplebytes-ui-upgrade-'))
  try {
    const legacy = join(home, 'storages', 'dsh-mobile-web')
    mkdirSync(legacy, { recursive: true })
    writeFileSync(join(legacy, 'auth.json'), '{"version":1,"devices":[]}', 'utf8')
    const env = { DSH_HOME: home } as NodeJS.ProcessEnv
    const migrated = dataDirectory(env)
    assert.equal(migrated, join(home, 'storages', 'dsh-mobile-ui'))
    assert.equal(existsSync(legacy), false)
    assert.equal(readFileSync(join(migrated, 'auth.json'), 'utf8'), '{"version":1,"devices":[]}')
    // Repeated startup is idempotent and explicit overrides still win.
    assert.equal(dataDirectory(env), migrated)
    const custom = join(home, 'custom')
    assert.equal(dataDirectory({ DSH_HOME: home, DSH_MOBILE_UI_DATA_DIR: custom }), custom)
    assert.equal(dataDirectory({ DSH_HOME: home, DSH_MOBILE_WEB_DATA_DIR: custom }), custom)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
