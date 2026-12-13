import crypto from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

export type UserRole = 'student' | 'organizer' | 'admin'

export interface AuthUser {
  id: number
  email: string
  name: string
  role: UserRole
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

const FALLBACK_SECRET = crypto
  .createHash('sha256')
  .update(process.cwd() + ':campuspulse-dev-secret')
  .digest('hex')

const JWT_SECRET = process.env.JWT_SECRET || FALLBACK_SECRET
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('[auth] Warning: JWT_SECRET env var not set; using derived fallback secret.')
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':')
  if (parts.length !== 2) return false
  const [salt, originalHex] = parts
  if (!salt || !originalHex) return false
  const derived = crypto.scryptSync(password, salt, 64)
  const original = Buffer.from(originalHex, 'hex')
  if (derived.length !== original.length) return false
  return crypto.timingSafeEqual(derived, original)
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

function base64UrlDecode(input: string): string {
  const padded = input + '='.repeat((4 - (input.length % 4)) % 4)
  return Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
}

export function signToken(user: AuthUser, ttlSeconds = 60 * 60 * 24 * 7): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const now = Math.floor(Date.now() / 1000)
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      iat: now,
      exp: now + ttlSeconds,
    })
  )
  const data = `${header}.${payload}`
  const sig = base64UrlEncode(crypto.createHmac('sha256', JWT_SECRET).update(data).digest())
  return `${data}.${sig}`
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [header, payload, sig] = parts
    if (!header || !payload || !sig) return null
    const data = `${header}.${payload}`
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', JWT_SECRET).update(data).digest()
    )
    const sigBuf = Buffer.from(sig)
    const expectedBuf = Buffer.from(expectedSig)
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null
    }
    const decoded = JSON.parse(base64UrlDecode(payload)) as {
      sub?: number
      email?: string
      name?: string
      role?: UserRole
      exp?: number
    }
    if (!decoded.sub || !decoded.email || !decoded.role || !decoded.exp) return null
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null
    return {
      id: decoded.sub,
      email: decoded.email,
      name: decoded.name || 'Campus User',
      role: decoded.role,
    }
  } catch {
    return null
  }
}

function extractBearer(req: Request): string | null {
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null
  return authHeader.slice(7).trim() || null
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractBearer(req)
  if (token) {
    const user = verifyToken(token)
    if (user) req.user = user
  }
  next()
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearer(req)
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' })
    return
  }
  const user = verifyToken(token)
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' })
    return
  }
  req.user = user
  next()
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' })
      return
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' })
      return
    }
    next()
  }
}
