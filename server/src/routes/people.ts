import { Router } from 'express'
import { z } from 'zod'
import { config } from '../config'
import { id, now, sql, tx } from '../db'
import { assertStudentCapacity, getBatch } from '../lib/access'
import { hashPassword, randomToken, signToken, verifyPassword } from '../lib/auth'
import { badRequest, conflict, forbidden, HttpError, must, parse, unauthorized, zEmail, zId } from '../lib/http'
import { allow, optionalAuth, type Ctx, type Role, type TenantRow, type UserRow } from '../middleware/auth'
import { effectivePlan } from '../plans'
import { membershipsOf, publicUser } from './auth'

const INVITE_TTL_DAYS = 14
const zRole = z.enum(['admin', 'instructor', 'mentor', 'student'])

type InviteRow = {
  id: string
  tenant_id: string
  email: string
  role: Role
  batch_id: string | null
  token: string
  invited_by: string | null
  expires_at: string
  accepted_at: string | null
  created_at: string
}

const inviteUrl = (token: string) => `${config.appUrl}/invite?token=${token}`

function inviteOut(i: InviteRow, withLink = true) {
  return {
    id: i.id,
    email: i.email,
    role: i.role,
    batchId: i.batch_id,
    status: i.accepted_at ? 'accepted' : i.expires_at < now() ? 'expired' : 'pending',
    expiresAt: i.expires_at,
    acceptedAt: i.accepted_at,
    createdAt: i.created_at,
    ...(withLink && !i.accepted_at && { acceptUrl: inviteUrl(i.token) }),
  }
}

/** Find a user by email or create a passwordless placeholder they claim via invite. */
export function ensureUser(email: string, name?: string) {
  const u = sql.get<UserRow>('SELECT * FROM users WHERE email = ?', email)
  if (u) return u.id
  const uid = id()
  sql.insert('users', { id: uid, email, name: name || email.split('@')[0], created_at: now() })
  return uid
}

/** Add a membership; never downgrades an existing staff role to student. */
export function ensureMembership(tenantId: string, userId: string, role: Role) {
  const m = sql.get<{ id: string; role: Role }>('SELECT id, role FROM memberships WHERE tenant_id = ? AND user_id = ?', tenantId, userId)
  if (!m) sql.insert('memberships', { id: id(), tenant_id: tenantId, user_id: userId, role, created_at: now() })
  else if (m.role === 'student' && role !== 'student') sql.update('memberships', m.id, { role })
}

/** Enrol a student in a batch, enforcing the plan's active-student limit and batch capacity. */
export function enroll(ctx: Pick<Ctx, 'tenant' | 'plan' | 'role' | 'userId' | 'viaApiKey'>, studentId: string, batchId: string, feeTotal?: number, feeDueDate?: string) {
  const batch = getBatch(ctx as Ctx, batchId)
  const existing = sql.get<{ id: string; status: string }>('SELECT id, status FROM enrollments WHERE batch_id = ? AND student_id = ?', batchId, studentId)
  if (existing && existing.status === 'active') return existing.id
  assertStudentCapacity(ctx as Ctx, studentId)
  if (batch.capacity) {
    const n = sql.get<{ n: number }>("SELECT COUNT(*) AS n FROM enrollments WHERE batch_id = ? AND status = 'active'", batchId)!.n
    if (n >= batch.capacity) throw conflict(`${batch.name} is full (${batch.capacity} seats)`)
  }
  const fee = feeTotal ?? sql.get<{ default_fee: number }>('SELECT default_fee FROM programs WHERE id = ?', batch.program_id)?.default_fee ?? 0
  if (existing) {
    sql.update('enrollments', existing.id, { status: 'active', fee_total: feeTotal, fee_due_date: feeDueDate })
    return existing.id
  }
  const eid = id()
  sql.insert('enrollments', { id: eid, tenant_id: ctx.tenant.id, batch_id: batchId, student_id: studentId, fee_total: fee, fee_due_date: feeDueDate, enrolled_at: now() })
  return eid
}

export function createInvite(ctx: Ctx, email: string, role: Role, batchId?: string | null) {
  if (batchId) getBatch(ctx, batchId)
  // Replace any pending invite for the same email.
  sql.run('DELETE FROM invites WHERE tenant_id = ? AND email = ? AND accepted_at IS NULL', ctx.tenant.id, email)
  const inv: InviteRow = {
    id: id(),
    tenant_id: ctx.tenant.id,
    email,
    role,
    batch_id: batchId ?? null,
    token: randomToken(),
    invited_by: ctx.userId,
    expires_at: new Date(Date.now() + INVITE_TTL_DAYS * 864e5).toISOString(),
    accepted_at: null,
    created_at: now(),
  }
  sql.insert('invites', inv)
  return inv
}

/* ================================================ tenant-scoped: /people */

export const peopleRouter = Router({ mergeParams: true })

peopleRouter.get('/members', allow('owner', 'admin', 'instructor', 'mentor'), (req, res) => {
  const q = parse(z.object({ role: z.enum(['owner', 'admin', 'instructor', 'mentor', 'student']).optional(), q: z.string().optional() }), req.query)
  const rows = sql.all(
    `SELECT u.id, u.name, u.email, m.role, m.status, m.created_at AS joinedAt,
            (u.password_hash IS NOT NULL) AS activated,
            (SELECT json_group_array(json_object('batchId', bs.batch_id, 'role', bs.role))
               FROM batch_staff bs JOIN batches b ON b.id = bs.batch_id WHERE bs.user_id = u.id AND b.tenant_id = m.tenant_id) AS batches
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = ? AND (? IS NULL OR m.role = ?) AND (? IS NULL OR u.name LIKE ? OR u.email LIKE ?)
     ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'instructor' THEN 2 WHEN 'mentor' THEN 3 ELSE 4 END, u.name`,
    req.ctx!.tenant.id,
    q.role,
    q.role,
    q.q,
    `%${q.q}%`,
    `%${q.q}%`,
  ).map((r) => ({ ...r, activated: !!r.activated, batches: JSON.parse(String(r.batches)) }))
  res.json({ data: rows })
})

peopleRouter.patch('/members/:userId', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const body = parse(z.object({ role: z.enum(['admin', 'instructor', 'mentor', 'student']).optional(), status: z.enum(['active', 'suspended']).optional() }), req.body)
  const m = must(sql.get<{ id: string; role: Role }>('SELECT id, role FROM memberships WHERE tenant_id = ? AND user_id = ?', ctx.tenant.id, req.params.userId), 'Member')
  if (m.role === 'owner') throw forbidden('The academy owner cannot be changed')
  if (body.role === 'admin' && ctx.role !== 'owner') throw forbidden('Only the owner can make admins')
  sql.update('memberships', m.id, body)
  res.json({ ok: true })
})

peopleRouter.delete('/members/:userId', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const m = must(sql.get<{ id: string; role: Role }>('SELECT id, role FROM memberships WHERE tenant_id = ? AND user_id = ?', ctx.tenant.id, req.params.userId), 'Member')
  if (m.role === 'owner') throw forbidden('The academy owner cannot be removed')
  tx(() => {
    sql.run('DELETE FROM memberships WHERE id = ?', m.id)
    sql.run('DELETE FROM batch_staff WHERE user_id = ? AND batch_id IN (SELECT id FROM batches WHERE tenant_id = ?)', req.params.userId, ctx.tenant.id)
    sql.run("UPDATE enrollments SET status = 'withdrawn' WHERE tenant_id = ? AND student_id = ? AND status = 'active'", ctx.tenant.id, req.params.userId)
  })
  res.status(204).end()
})

peopleRouter.get('/invites', allow('owner', 'admin'), (req, res) => {
  const rows = sql.all<InviteRow>('SELECT * FROM invites WHERE tenant_id = ? ORDER BY created_at DESC', req.ctx!.tenant.id)
  res.json({ data: rows.map((r) => inviteOut(r)) })
})

/** Invite one or many people. There is no mail server — the response contains each accept link to send. */
peopleRouter.post('/invites', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const body = parse(
    z.object({ emails: z.array(zEmail).min(1).max(200), role: zRole, batchId: zId.optional() }),
    Array.isArray(req.body?.emails) ? req.body : { ...req.body, emails: req.body?.email ? [req.body.email] : [] },
  )
  if (body.role === 'admin' && ctx.role !== 'owner') throw forbidden('Only the owner can invite admins')
  if (body.role === 'student') {
    const fresh = body.emails.filter((e) => {
      const u = sql.get<{ id: string }>('SELECT id FROM users WHERE email = ?', e)
      return !u || !sql.get("SELECT 1 FROM enrollments WHERE tenant_id = ? AND student_id = ? AND status = 'active'", ctx.tenant.id, u.id)
    })
    assertStudentCapacity(ctx, null, fresh.length)
  }
  const out = tx(() => body.emails.map((e) => inviteOut(createInvite(ctx, e, body.role, body.batchId))))
  res.status(201).json({ data: out })
})

peopleRouter.post('/invites/:inviteId/resend', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const inv = must(sql.get<InviteRow>('SELECT * FROM invites WHERE id = ? AND tenant_id = ?', req.params.inviteId, ctx.tenant.id), 'Invite')
  if (inv.accepted_at) throw conflict('This invite was already accepted')
  res.json(inviteOut(createInvite(ctx, inv.email, inv.role, inv.batch_id)))
})

peopleRouter.delete('/invites/:inviteId', allow('owner', 'admin'), (req, res) => {
  const n = sql.run('DELETE FROM invites WHERE id = ? AND tenant_id = ? AND accepted_at IS NULL', req.params.inviteId, req.ctx!.tenant.id).changes
  must(n ? true : null, 'Pending invite')
  res.status(204).end()
})

/* ============================================ public: /api/invites/:token */

export const invitesPublicRouter = Router()

function loadInvite(token: string) {
  const inv = sql.get<InviteRow>('SELECT * FROM invites WHERE token = ?', token)
  if (!inv) throw new HttpError(404, 'invite_invalid', 'This invite link is not valid')
  if (inv.accepted_at) throw new HttpError(410, 'invite_used', 'This invite was already accepted — sign in instead')
  if (inv.expires_at < now()) throw new HttpError(410, 'invite_expired', 'This invite has expired — ask for a new one')
  return inv
}

invitesPublicRouter.get('/:token', (req, res) => {
  const inv = loadInvite(String(req.params.token))
  const t = sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', inv.tenant_id)!
  const u = sql.get<UserRow>('SELECT * FROM users WHERE email = ?', inv.email)
  const inviter = inv.invited_by ? sql.get<{ name: string }>('SELECT name FROM users WHERE id = ?', inv.invited_by) : undefined
  const batch = inv.batch_id
    ? sql.get<{ name: string; programName: string; startDate: string | null; endDate: string | null; schedule: string | null; durationWeeks: number | null }>(
        `SELECT b.name, p.name AS programName, b.start_date AS startDate, b.end_date AS endDate, b.schedule, p.duration_weeks AS durationWeeks
         FROM batches b JOIN programs p ON p.id = b.program_id WHERE b.id = ?`,
        inv.batch_id,
      )
    : undefined
  res.json({
    email: inv.email,
    role: inv.role,
    academy: { id: t.id, name: t.name, logoUrl: t.logo_url },
    batch: batch?.name ?? null,
    batchDetails: batch ?? null,
    invitedBy: inviter?.name ?? null,
    expiresAt: inv.expires_at,
    /** true → show "sign in to accept"; false → show "set your name & password". */
    accountExists: !!u?.password_hash,
  })
})

/**
 * Accept an invite.
 *  - New person: send { name, password } → account is created/claimed and a token returned.
 *  - Existing account: send the Bearer token of the invited email, or { password } of that account.
 */
invitesPublicRouter.post('/:token/accept', optionalAuth, async (req, res) => {
  const inv = loadInvite(String(req.params.token))
  const body = parse(z.object({ name: z.string().trim().min(1).max(120).optional(), password: z.string().min(8).max(200).optional() }), req.body)
  let user = sql.get<UserRow>('SELECT * FROM users WHERE email = ?', inv.email)

  if (req.user) {
    if (req.user.email.toLowerCase() !== inv.email.toLowerCase()) throw forbidden(`This invite is for ${inv.email}. Sign out and try again.`)
  } else if (user?.password_hash) {
    if (!body.password || !(await verifyPassword(body.password, user.password_hash))) throw unauthorized('Sign in as ' + inv.email + ' to accept this invite')
  } else {
    if (!body.password) throw badRequest('Choose a password (at least 8 characters)')
  }
  const newHash = !user?.password_hash && body.password ? await hashPassword(body.password) : undefined

  const tenant = sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', inv.tenant_id)!
  const ctx = { tenant, plan: effectivePlan(tenant), role: 'owner' as Role, userId: inv.invited_by ?? '', viaApiKey: false }

  tx(() => {
    const uid = user?.id ?? ensureUser(inv.email, body.name)
    if (newHash) sql.update('users', uid, { password_hash: newHash, name: body.name })
    ensureMembership(inv.tenant_id, uid, inv.role)
    if (inv.batch_id) {
      if (inv.role === 'student') enroll(ctx, uid, inv.batch_id)
      else if (inv.role === 'instructor' || inv.role === 'mentor')
        sql.run('INSERT OR REPLACE INTO batch_staff (batch_id, user_id, role) VALUES (?, ?, ?)', inv.batch_id, uid, inv.role)
    }
    sql.update('invites', inv.id, { accepted_at: now() })
    user = sql.get<UserRow>('SELECT * FROM users WHERE id = ?', uid)!
  })

  res.json({ token: signToken(user!.id), user: publicUser(user!), memberships: membershipsOf(user!.id), tenantId: inv.tenant_id })
})
