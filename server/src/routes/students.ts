import { Router } from 'express'
import { z } from 'zod'
import { config } from '../config'
import { sql, tx } from '../db'
import { assertStudentCapacity, getBatch } from '../lib/access'
import { conflict, must, parse, zDate, zEmail, zId, zMoney } from '../lib/http'
import { csv, enrollments } from '../lib/metrics'
import { allow, requireFeature } from '../middleware/auth'
import { createInvite, enroll, ensureMembership, ensureUser } from './people'

export const studentsRouter = Router({ mergeParams: true })
const staff = allow('owner', 'admin')

function studentList(tenantId: string, f: { batchId?: string; status?: string; q?: string }) {
  const students = sql.all<{ id: string; name: string; email: string; memberStatus: string; activated: number; joinedAt: string }>(
    `SELECT u.id, u.name, u.email, m.status AS memberStatus, (u.password_hash IS NOT NULL) AS activated, m.created_at AS joinedAt
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = ? AND m.role = 'student' AND (? IS NULL OR u.name LIKE ? OR u.email LIKE ?)
     ORDER BY u.name`,
    tenantId,
    f.q,
    `%${f.q}%`,
    `%${f.q}%`,
  )
  const ens = enrollments('e.tenant_id = ?', tenantId)
  const byStudent = Map.groupBy(ens, (e) => e.studentId as string)
  return students
    .map((s) => ({ ...s, activated: !!s.activated, enrollments: byStudent.get(s.id) ?? [] }))
    .filter((s) => !f.batchId || s.enrollments.some((e) => e.batchId === f.batchId))
    .filter((s) => !f.status || s.enrollments.some((e) => e.status === f.status))
}

const zFilter = z.object({ batchId: zId.optional(), status: z.enum(['active', 'paused', 'withdrawn', 'completed']).optional(), q: z.string().optional() })

studentsRouter.get('/', staff, (req, res) => {
  res.json({ data: studentList(req.ctx!.tenant.id, parse(zFilter, req.query)) })
})

/** CSV export (Growth plan feature). */
studentsRouter.get('/export.csv', staff, requireFeature('csv_export'), (req, res) => {
  const rows = enrollments('e.tenant_id = ?', req.ctx!.tenant.id)
  const cols = ['studentName', 'studentEmail', 'programName', 'batchName', 'status', 'enrolledAt', 'feeTotal', 'feePaid', 'feeBalance', 'feeStatus', 'attendanceRate', 'assignmentProgress', 'certificateCode']
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="students-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send(csv(rows, cols))
})

/**
 * Add a student. Creates the account (if new), enrols them in a batch, and returns an
 * invite link they use to set their password.
 */
studentsRouter.post('/', staff, (req, res) => {
  const ctx = req.ctx!
  const body = parse(
    z.object({ name: z.string().trim().min(1).max(120), email: zEmail, batchId: zId.optional(), feeTotal: zMoney.optional(), feeDueDate: zDate.optional() }),
    req.body,
  )
  const result = tx(() => {
    const existing = sql.get<{ id: string; role: string }>(
      'SELECT u.id, m.role FROM users u JOIN memberships m ON m.user_id = u.id AND m.tenant_id = ? WHERE u.email = ?',
      ctx.tenant.id,
      body.email,
    )
    if (existing && existing.role !== 'student') throw conflict(`${body.email} is already a ${existing.role} in this academy`)
    const uid = ensureUser(body.email, body.name)
    ensureMembership(ctx.tenant.id, uid, 'student')
    const enrollmentId = body.batchId ? enroll(ctx, uid, body.batchId, body.feeTotal, body.feeDueDate) : null
    const activated = !!sql.get('SELECT 1 FROM users WHERE id = ? AND password_hash IS NOT NULL', uid)
    const invite = activated ? null : createInvite(ctx, body.email, 'student')
    return { uid, enrollmentId, invite }
  })
  res.status(201).json({
    student: studentList(ctx.tenant.id, {}).find((s) => s.id === result.uid),
    enrollmentId: result.enrollmentId,
    inviteUrl: result.invite ? `${config.appUrl}/invite?token=${result.invite.token}` : null,
  })
})

/** Bulk import: [{ name, email }] into one batch. */
studentsRouter.post('/import', staff, (req, res) => {
  const ctx = req.ctx!
  const body = parse(
    z.object({ batchId: zId, students: z.array(z.object({ name: z.string().trim().min(1), email: zEmail })).min(1).max(1000), feeTotal: zMoney.optional() }),
    req.body,
  )
  getBatch(ctx, body.batchId)
  const out = tx(() =>
    body.students.map((s) => {
      const uid = ensureUser(s.email, s.name)
      ensureMembership(ctx.tenant.id, uid, 'student')
      enroll(ctx, uid, body.batchId, body.feeTotal)
      return { email: s.email, id: uid }
    }),
  )
  res.status(201).json({ imported: out.length, data: out })
})

studentsRouter.get('/:studentId', allow('owner', 'admin', 'instructor', 'mentor'), (req, res) => {
  const ctx = req.ctx!
  const s = must(
    sql.get<{ id: string; name: string; email: string; memberStatus: string; activated: number; joinedAt: string }>(
      `SELECT u.id, u.name, u.email, m.status AS memberStatus, (u.password_hash IS NOT NULL) AS activated, m.created_at AS joinedAt
       FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.role = 'student' AND u.id = ?`,
      ctx.tenant.id,
      req.params.studentId,
    ),
    'Student',
  )
  const ens = enrollments('e.tenant_id = ? AND e.student_id = ?', ctx.tenant.id, String(req.params.studentId))
  const payments = sql.all(
    `SELECT fp.id, fp.enrollment_id AS enrollmentId, fp.amount, fp.method, fp.reference, fp.paid_at AS paidAt
     FROM fee_payments fp JOIN enrollments e ON e.id = fp.enrollment_id WHERE e.tenant_id = ? AND e.student_id = ? ORDER BY fp.paid_at DESC`,
    ctx.tenant.id,
    req.params.studentId,
  )
  const submissions = sql.all(
    `SELECT s.id, s.assignment_id AS assignmentId, a.title AS assignmentTitle, s.attempt, s.status, s.score, s.submitted_at AS submittedAt, s.reviewed_at AS reviewedAt
     FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.tenant_id = ? AND s.student_id = ? ORDER BY s.submitted_at DESC LIMIT 50`,
    ctx.tenant.id,
    req.params.studentId,
  )
  res.json({ ...s, activated: !!s.activated, enrollments: ens, payments, submissions })
})

studentsRouter.patch('/:studentId', staff, (req, res) => {
  const ctx = req.ctx!
  const body = parse(z.object({ name: z.string().trim().min(1).max(120).optional(), status: z.enum(['active', 'suspended']).optional() }), req.body)
  const m = must(sql.get<{ id: string }>("SELECT id FROM memberships WHERE tenant_id = ? AND user_id = ? AND role = 'student'", ctx.tenant.id, req.params.studentId), 'Student')
  tx(() => {
    if (body.name) sql.update('users', req.params.studentId as string, { name: body.name })
    if (body.status) sql.update('memberships', m.id, { status: body.status })
  })
  res.json({ ok: true })
})

/** Enrol an existing student in another batch. */
studentsRouter.post('/:studentId/enrollments', staff, (req, res) => {
  const ctx = req.ctx!
  const body = parse(z.object({ batchId: zId, feeTotal: zMoney.optional(), feeDueDate: zDate.optional() }), req.body)
  must(sql.get("SELECT 1 FROM memberships WHERE tenant_id = ? AND user_id = ? AND role = 'student'", ctx.tenant.id, req.params.studentId), 'Student')
  const eid = tx(() => enroll(ctx, req.params.studentId as string, body.batchId, body.feeTotal, body.feeDueDate))
  res.status(201).json(enrollments('e.id = ?', eid)[0])
})

/** Enrollment changes: pause / withdraw / complete / move batch / fee terms. */
studentsRouter.patch('/enrollments/:enrollmentId', staff, (req, res) => {
  const ctx = req.ctx!
  const body = parse(
    z.object({ status: z.enum(['active', 'paused', 'withdrawn', 'completed']).optional(), feeTotal: zMoney.optional(), feeDueDate: zDate.nullable().optional() }),
    req.body,
  )
  const e = must(sql.get<{ id: string; student_id: string; status: string }>('SELECT * FROM enrollments WHERE id = ? AND tenant_id = ?', req.params.enrollmentId, ctx.tenant.id), 'Enrollment')
  if (body.status === 'active' && e.status !== 'active') {
    // Re-activating counts toward the plan again.
    assertStudentCapacity(ctx, e.student_id)
  }
  sql.update('enrollments', e.id, { status: body.status, fee_total: body.feeTotal, fee_due_date: body.feeDueDate })
  res.json(enrollments('e.id = ?', e.id)[0])
})

studentsRouter.delete('/:studentId', staff, (req, res) => {
  const ctx = req.ctx!
  must(sql.get("SELECT 1 FROM memberships WHERE tenant_id = ? AND user_id = ? AND role = 'student'", ctx.tenant.id, req.params.studentId), 'Student')
  tx(() => {
    sql.run("UPDATE enrollments SET status = 'withdrawn' WHERE tenant_id = ? AND student_id = ? AND status IN ('active','paused')", ctx.tenant.id, req.params.studentId)
    sql.run("DELETE FROM memberships WHERE tenant_id = ? AND user_id = ? AND role = 'student'", ctx.tenant.id, req.params.studentId)
  })
  res.status(204).end()
})
