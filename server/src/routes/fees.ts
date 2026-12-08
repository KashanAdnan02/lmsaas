import { Router } from 'express'
import { z } from 'zod'
import { id, now, sql } from '../db'
import { badRequest, must, parse, zDate, zId } from '../lib/http'
import { csv, enrollments, type FeeStatus } from '../lib/metrics'
import { allow, requireFeature } from '../middleware/auth'

/**
 * Student tuition fees the academy collects (recorded by staff).
 * Amounts are integers in the academy's currency minor unit or whole units — the API is agnostic, just be consistent.
 */
export const feesRouter = Router({ mergeParams: true })
feesRouter.use(allow('owner', 'admin'))

const zStatus = z.enum(['paid', 'partial', 'due', 'overdue', 'none', 'outstanding'])

function feeRows(tenantId: string, f: { status?: z.infer<typeof zStatus>; batchId?: string; q?: string }) {
  return enrollments("e.tenant_id = ? AND e.status != 'withdrawn' AND (? IS NULL OR e.batch_id = ?) AND (? IS NULL OR u.name LIKE ? OR u.email LIKE ?)", tenantId, f.batchId ?? null, f.batchId ?? null, f.q ?? null, `%${f.q}%`, `%${f.q}%`)
    .filter((r) => {
      if (!f.status) return true
      if (f.status === 'outstanding') return (['partial', 'due', 'overdue'] as FeeStatus[]).includes(r.feeStatus)
      return r.feeStatus === f.status
    })
    .map((r) => ({
      enrollmentId: r.enrollmentId,
      studentId: r.studentId,
      studentName: r.studentName,
      studentEmail: r.studentEmail,
      batchId: r.batchId,
      batchName: r.batchName,
      feeTotal: r.feeTotal,
      feePaid: r.feePaid,
      feeBalance: r.feeBalance,
      feeDueDate: r.feeDueDate,
      feeStatus: r.feeStatus,
      lastPaymentAt: r.lastPaymentAt,
    }))
}

/** Fee overview + per-student list. ?status=paid|partial|due|overdue|outstanding */
feesRouter.get('/', (req, res) => {
  const ctx = req.ctx!
  const q = parse(z.object({ status: zStatus.optional(), batchId: z.string().optional(), q: z.string().optional() }), req.query)
  const all = feeRows(ctx.tenant.id, { batchId: q.batchId })
  const monthStart = new Date().toISOString().slice(0, 7) + '-01'
  const summary = {
    billed: all.reduce((s, r) => s + r.feeTotal, 0),
    collected: all.reduce((s, r) => s + r.feePaid, 0),
    outstanding: all.reduce((s, r) => s + r.feeBalance, 0),
    overdue: all.filter((r) => r.feeStatus === 'overdue').reduce((s, r) => s + r.feeBalance, 0),
    overdueCount: all.filter((r) => r.feeStatus === 'overdue').length,
    collectedThisMonth:
      sql.get<{ n: number }>('SELECT COALESCE(SUM(amount),0) AS n FROM fee_payments WHERE tenant_id = ? AND paid_at >= ?', ctx.tenant.id, monthStart)?.n ?? 0,
    counts: Object.fromEntries(['paid', 'partial', 'due', 'overdue', 'none'].map((s) => [s, all.filter((r) => r.feeStatus === s).length])),
  }
  res.json({ summary, data: q.status || q.q ? feeRows(ctx.tenant.id, q) : all })
})

feesRouter.get('/export.csv', requireFeature('csv_export'), (req, res) => {
  const rows = feeRows(req.ctx!.tenant.id, {})
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="fees-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send(csv(rows, ['studentName', 'studentEmail', 'batchName', 'feeTotal', 'feePaid', 'feeBalance', 'feeDueDate', 'feeStatus', 'lastPaymentAt']))
})

feesRouter.get('/payments', (req, res) => {
  const ctx = req.ctx!
  const q = parse(z.object({ enrollmentId: z.string().optional(), from: z.string().optional(), to: z.string().optional() }), req.query)
  const rows = sql.all(
    `SELECT fp.id, fp.enrollment_id AS enrollmentId, u.name AS studentName, b.name AS batchName, fp.amount, fp.method, fp.reference,
            fp.paid_at AS paidAt, r.name AS recordedBy, fp.created_at AS createdAt
     FROM fee_payments fp JOIN enrollments e ON e.id = fp.enrollment_id JOIN users u ON u.id = e.student_id JOIN batches b ON b.id = e.batch_id
     LEFT JOIN users r ON r.id = fp.recorded_by
     WHERE fp.tenant_id = ? AND (? IS NULL OR fp.enrollment_id = ?) AND (? IS NULL OR fp.paid_at >= ?) AND (? IS NULL OR fp.paid_at < ?)
     ORDER BY fp.paid_at DESC LIMIT 500`,
    ctx.tenant.id,
    q.enrollmentId,
    q.enrollmentId,
    q.from,
    q.from,
    q.to,
    q.to,
  )
  res.json({ data: rows })
})

/** Record a payment (the "Record payment" form). */
feesRouter.post('/payments', (req, res) => {
  const ctx = req.ctx!
  const b = parse(
    z.object({
      enrollmentId: zId,
      amount: z.number().int().positive(),
      method: z.enum(['cash', 'bank_transfer', 'card', 'wallet', 'other']),
      reference: z.string().max(200).nullable().optional(),
      paidAt: zDate.optional(),
      allowOverpay: z.boolean().optional(),
    }),
    req.body,
  )
  const e = must(enrollments('e.id = ? AND e.tenant_id = ?', b.enrollmentId, ctx.tenant.id)[0], 'Enrollment')
  if (!b.allowOverpay && b.amount > e.feeBalance) throw badRequest(`That is more than the remaining balance (${e.feeBalance})`, { balance: e.feeBalance })
  const pid = id()
  sql.insert('fee_payments', {
    id: pid,
    tenant_id: ctx.tenant.id,
    enrollment_id: b.enrollmentId,
    amount: b.amount,
    method: b.method,
    reference: b.reference,
    paid_at: b.paidAt ?? now().slice(0, 10),
    recorded_by: ctx.userId,
    created_at: now(),
  })
  res.status(201).json({ id: pid, enrollment: feeRows(ctx.tenant.id, {}).find((r) => r.enrollmentId === b.enrollmentId) })
})

/** Void a mistaken payment entry. */
feesRouter.delete('/payments/:paymentId', allow('owner'), (req, res) => {
  const n = sql.run('DELETE FROM fee_payments WHERE id = ? AND tenant_id = ?', req.params.paymentId, req.ctx!.tenant.id).changes
  must(n ? true : null, 'Payment')
  res.status(204).end()
})
