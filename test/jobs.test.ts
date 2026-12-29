import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizedJobStatus } from '../src/host/dsh.ts'

test('local job nonzero exit code is surfaced as failed', () => {
  assert.equal(normalizedJobStatus('completed', 7), 'failed')
  assert.equal(normalizedJobStatus('completed', 0), 'completed')
  assert.equal(normalizedJobStatus('completed', undefined), 'completed')
  assert.equal(normalizedJobStatus('killed', undefined), 'killed')
  assert.equal(normalizedJobStatus('running', undefined), 'running')
})
