import { Router } from 'express'
import { z } from 'zod'
import { id, now, sql, tx } from '../db'
import { shortCode } from '../lib/auth'
import { conflict, HttpError, must, parse, zId } from '../lib/http'
import { enrollments } from '../lib/metrics'
import { allow, type TenantRow } from '../middleware/auth'
import { hasFeature } from '../plans'

export const certificatesRouter = Router({ mergeParams: true })

const SELECT = /* sql */ `
  SELECT c.id, c.code, c.issued_at AS issuedAt, c.revoked_at AS revokedAt, c.enrollment_id AS enrollmentId,
         u.id AS studentId, u.name AS studentName, b.name AS batchName, p.name AS programName, p.duration_weeks AS durationWeeks,
         b.start_date AS startDate, b.end_date AS endDate, c.tenant_id AS tenantId
  FROM certificates c JOIN enrollments e ON e.id = c.enrollment_id JOIN users u ON u.id = e.student_id
  JOIN batches b ON b.id = e.batch_id JOIN programs p ON p.id = b.program_id`

/** Branding on a certificate depends on the plan: Free shows CohortDesk, Starter+ shows your logo, Academy can white-label. */
function branding(t: TenantRow) {
  const custom = hasFeature(t, 'certificate_branding')
  return {
    academyName: t.name,
    logoUrl: custom ? t.logo_url : null,
    brandColor: custom ? t.brand_color : null,
    poweredBy: hasFeature(t, 'white_label') ? null : 'CohortDesk',
  }
}

certificatesRouter.get('/', (req, res) => {
  const ctx = req.ctx!
  const mine = ctx.role === 'student'
  const rows = sql.all(`${SELECT} WHERE c.tenant_id = ? ${mine ? 'AND e.student_id = ?' : ''} ORDER BY c.issued_at DESC`, ctx.tenant.id, ...(mine ? [ctx.userId] : []))
  res.json({ data: rows, branding: branding(ctx.tenant) })
})

/** Issue a certificate; marks the enrollment completed. */
certificatesRouter.post('/', allow('owner', 'admin', 'instructor'), (req, res) => {
  const ctx = req.ctx!
  const b = parse(z.object({ enrollmentId: zId, force: z.boolean().optional() }), req.body)
  const e = must(enrollments('e.id = ? AND e.tenant_id = ?', b.enrollmentId, ctx.tenant.id)[0], 'Enrollment')
  if (ctx.role === 'instructor' && !sql.get("SELECT 1 FROM batch_staff WHERE batch_id = ? AND user_id = ? AND role = 'instructor'", e.batchId, ctx.userId))
    throw new HttpError(403, 'forbidden', 'Only this batch’s instructor can issue its certificates')
  if (e.certificateCode) throw conflict('A certificate was already issued for this enrollment')
  // Completion rule: every published assignment approved (override with force by staff).
  if (!b.force && e.assignmentsTotal > 0 && e.assignmentsApproved < e.assignmentsTotal)
    throw conflict(`${e.studentName} has ${e.assignmentsApproved}/${e.assignmentsTotal} assignments approved. Pass force: true to issue anyway.`)
  const cid = id()
  tx(() => {
    sql.insert('certificates', { id: cid, tenant_id: ctx.tenant.id, enrollment_id: b.enrollmentId, code: shortCode(), issued_at: now(), issued_by: ctx.userId })
    sql.run("UPDATE enrollments SET status = 'completed' WHERE id = ?", b.enrollmentId)
  })
  res.status(201).json({ ...sql.get(`${SELECT} WHERE c.id = ?`, cid), branding: branding(ctx.tenant) })
})

certificatesRouter.post('/:certificateId/revoke', allow('owner', 'admin'), (req, res) => {
  const n = sql.run('UPDATE certificates SET revoked_at = ? WHERE id = ? AND tenant_id = ? AND revoked_at IS NULL', now(), req.params.certificateId, req.ctx!.tenant.id).changes
  must(n ? true : null, 'Active certificate')
  res.json({ ok: true })
})

/* ---------------------------------------------- public verification page */

export const verifyRouter = Router()

verifyRouter.get('/:code', (req, res) => {
  const c = sql.get<Record<string, unknown> & { tenantId: string; revokedAt: string | null }>(`${SELECT} WHERE c.code = ?`, req.params.code.toUpperCase().trim())
  if (!c) {
    res.status(404).json({ valid: false, error: { code: 'not_found', message: 'No certificate with this ID' } })
    return
  }
  const t = sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', c.tenantId)!
  const { tenantId: _t, enrollmentId: _e, studentId: _s, id: _i, ...pub } = c
  res.json({ valid: !c.revokedAt, certificate: pub, branding: branding(t) })
})
