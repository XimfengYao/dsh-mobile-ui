import { randomBytes } from 'node:crypto'

export function randomBase64(bytes = 24): string {
  return randomBytes(bytes).toString('base64url')
}
