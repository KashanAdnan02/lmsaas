import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { createHash, randomBytes } from 'node:crypto'
import { config } from '../config'

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10)
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash)

export function signToken(userId: string) {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] })
}

export function verifyToken(token: string): string | null {
  try {
    const p = jwt.verify(token, config.jwtSecret)
    return typeof p === 'object' && typeof p.sub === 'string' ? p.sub : null
  } catch {
    return null
  }
}

export const randomToken = (bytes = 24) => randomBytes(bytes).toString('base64url')
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/** Short human-friendly code, e.g. for certificates: CD-7K2M-9QXA */
export function shortCode(prefix = 'CD') {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const b = randomBytes(8)
  const s = [...b].map((x) => alphabet[x % alphabet.length]).join('')
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4)}`
}

export function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'academy'
  )
}
