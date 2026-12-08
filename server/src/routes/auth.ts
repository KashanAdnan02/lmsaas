import { Router } from 'express'
import { z } from 'zod'
import { id, now, sql, tx } from '../db'
import { hashPassword, signToken, verifyPassword } from '../lib/auth'
import { conflict, parse, unauthorized, zEmail } from '../lib/http'
import { requireAuth, type UserRow } from '../middleware/auth'
import { createTenant, tenantSummary } from './tenants'

export const authRouter = Router()

const zPassword = z.string().min(8, 'Password must be at least 8 characters').max(200)

export const publicUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.created_at })

export function membershipsOf(userId: string) {
  return sql
    .all<{ tenant_id: string; role: string }>("SELECT tenant_id, role FROM memberships WHERE user_id = ? AND status = 'active' ORDER BY created_at", userId)
    .map((m) => ({ role: m.role, tenant: tenantSummary(m.tenant_id) }))
}

/**
 * Sign up. Optionally creates the user's academy in the same call
 * (the "Create academy" onboarding step) so the owner lands in a ready tenant.
 */
authRouter.post('/signup', async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(1).max(120),
      email: zEmail,
      password: zPassword,
      academy: z.object({ name: z.string().trim().min(2).max(120), slug: z.string().optional(), size: z.string().optional() }).optional(),
    }),
    req.body,
  )
  const existing = sql.get<UserRow>('SELECT * FROM users WHERE email = ?', body.email)
  // Accounts pre-created by an invite can only be claimed through the invite link (proves email ownership).
  if (existing) throw conflict(existing.password_hash ? 'An account with this email already exists' : 'You have a pending invite — open the link in your invite email to set a password')
  const hash = await hashPassword(body.password)

  const user = tx(() => {
    const uid = id()
    sql.insert('users', { id: uid, email: body.email, name: body.name, password_hash: hash, created_at: now() })
    if (body.academy) createTenant(uid, body.academy)
    return sql.get<UserRow>('SELECT * FROM users WHERE id = ?', uid)!
  })

  res.status(201).json({ token: signToken(user.id), user: publicUser(user), memberships: membershipsOf(user.id) })
})

authRouter.post('/login', async (req, res) => {
  const body = parse(z.object({ email: zEmail, password: z.string().min(1) }), req.body)
  const user = sql.get<UserRow>('SELECT * FROM users WHERE email = ?', body.email)
  if (!user?.password_hash || !(await verifyPassword(body.password, user.password_hash))) throw unauthorized('Email or password is incorrect')
  res.json({ token: signToken(user.id), user: publicUser(user), memberships: membershipsOf(user.id) })
})

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user!), memberships: membershipsOf(req.user!.id) })
})

authRouter.patch('/me', requireAuth, async (req, res) => {
  const body = parse(
    z.object({ name: z.string().trim().min(1).max(120).optional(), currentPassword: z.string().optional(), newPassword: zPassword.optional() }),
    req.body,
  )
  const u = req.user!
  let hash: string | undefined
  if (body.newPassword) {
    if (u.password_hash && !(body.currentPassword && (await verifyPassword(body.currentPassword, u.password_hash))))
      throw unauthorized('Current password is incorrect')
    hash = await hashPassword(body.newPassword)
  }
  sql.update('users', u.id, { name: body.name, password_hash: hash })
  res.json({ user: publicUser(sql.get<UserRow>('SELECT * FROM users WHERE id = ?', u.id)!) })
})
