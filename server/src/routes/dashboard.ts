import { Router } from 'express'
import { sql } from '../db'
import { activeStudentCount, inList, liveBatchCount, visibleBatchIds } from '../lib/access'
import { enrollments } from '../lib/metrics'
import { allow, requireFeature } from '../middleware/auth'

export const dashboardRouter = Router({ mergeParams: true })
const iso = () => new Date().toISOString()

/** Owner/admin home: headline numbers (all plans). */
dashboardRouter.get('/dashboard', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const t = ctx.tenant.id
  const ens = enrollments("e.tenant_id = ? AND e.status != 'withdrawn'", t)
  const live = ens.filter((e) => e.status === 'active')
  const attendance = sql.get<{ rate: number | null }>(
    `SELECT ROUND(100.0 * SUM(a.status IN ('present','late')) / NULLIF(COUNT(*),0)) AS rate
     FROM attendance a JOIN class_sessions s ON s.id = a.session_id WHERE s.tenant_id = ? AND s.starts_at >= ?`,
    t,
    new Date(Date.now() - 30 * 864e5).toISOString(),
  )
  const upcoming = sql.all(
    `SELECT s.id, s.title, s.starts_at AS startsAt, b.name AS batchName FROM class_sessions s JOIN batches b ON b.id = s.batch_id
     WHERE s.tenant_id = ? AND s.starts_at >= ? ORDER BY s.starts_at LIMIT 5`,
    t,
    iso(),
  )
  const reviewBacklog = sql.get<{ n: number; oldest: string | null }>(
    "SELECT COUNT(*) AS n, MIN(submitted_at) AS oldest FROM submissions WHERE tenant_id = ? AND status IN ('submitted','resubmitted')",
    t,
  )
  res.json({
    plan: { id: ctx.plan.id, name: ctx.plan.name },
    usage: { activeStudents: activeStudentCount(t), maxStudents: ctx.plan.maxStudents, liveBatches: liveBatchCount(t), maxBatches: ctx.plan.maxBatches },
    students: { active: live.length, atRisk: live.filter((e) => (e.attendanceRate ?? 100) < 75).length },
    fees: {
      collected: ens.reduce((s, e) => s + e.feePaid, 0),
      outstanding: ens.reduce((s, e) => s + e.feeBalance, 0),
      overdueCount: ens.filter((e) => e.feeStatus === 'overdue').length,
    },
    attendanceRate30d: attendance?.rate ?? null,
    reviewBacklog: { count: reviewBacklog?.n ?? 0, oldestSubmittedAt: reviewBacklog?.oldest ?? null },
    upcomingClasses: upcoming,
  })
})

/** Per-batch analytics, cohort health and revenue trend (Growth+). */
dashboardRouter.get('/dashboard/analytics', allow('owner', 'admin'), requireFeature('owner_analytics'), (req, res) => {
  const t = req.ctx!.tenant.id
  const batches = sql.all<{ id: string; name: string; status: string }>("SELECT id, name, status FROM batches WHERE tenant_id = ? AND status IN ('upcoming','active') ORDER BY start_date", t)
  const perBatch = batches.map((b) => {
    const ens = enrollments("e.batch_id = ? AND e.status != 'withdrawn'", b.id)
    const avg = (xs: (number | null)[]) => {
      const v = xs.filter((x): x is number => x !== null)
      return v.length ? Math.round(v.reduce((a, c) => a + c, 0) / v.length) : null
    }
    return {
      batchId: b.id,
      name: b.name,
      status: b.status,
      students: ens.length,
      attendanceRate: avg(ens.map((e) => e.attendanceRate)),
      assignmentProgress: avg(ens.map((e) => e.assignmentProgress)),
      atRisk: ens
        .filter((e) => (e.attendanceRate ?? 100) < 75 || e.feeStatus === 'overdue')
        .map((e) => ({ studentId: e.studentId, name: e.studentName, attendanceRate: e.attendanceRate, feeStatus: e.feeStatus })),
      feeCollected: ens.reduce((s, e) => s + e.feePaid, 0),
      feeOutstanding: ens.reduce((s, e) => s + e.feeBalance, 0),
    }
  })
  const revenueByMonth = sql.all(
    "SELECT substr(paid_at, 1, 7) AS month, SUM(amount) AS amount, COUNT(*) AS payments FROM fee_payments WHERE tenant_id = ? GROUP BY month ORDER BY month DESC LIMIT 12",
    t,
  )
  const mentorLoad = sql.all(
    `SELECT u.id, u.name, COUNT(*) AS reviewed30d,
            ROUND(AVG((julianday(s.reviewed_at) - julianday(s.submitted_at)) * 24), 1) AS avgTurnaroundHours
     FROM submissions s JOIN users u ON u.id = s.reviewer_id WHERE s.tenant_id = ? AND s.reviewed_at >= ? GROUP BY u.id ORDER BY reviewed30d DESC`,
    t,
    new Date(Date.now() - 30 * 864e5).toISOString(),
  )
  res.json({ batches: perBatch, revenueByMonth, mentorLoad })
})

/** Instructor / mentor home. */
dashboardRouter.get('/me/teaching', allow('instructor', 'mentor', 'owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const ids = visibleBatchIds(ctx)
  const batches = sql.all(
    `SELECT b.id, b.name, b.status, (SELECT COUNT(*) FROM enrollments e WHERE e.batch_id = b.id AND e.status = 'active') AS students
     FROM batches b WHERE b.id IN (${inList(ids)}) AND b.status IN ('upcoming','active') ORDER BY b.start_date`,
    ...ids,
  )
  const today = sql.all(
    `SELECT s.id, s.title, s.starts_at AS startsAt, s.duration_min AS durationMin, s.location, b.name AS batchName,
            (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id) AS marked
     FROM class_sessions s JOIN batches b ON b.id = s.batch_id WHERE s.batch_id IN (${inList(ids)}) AND s.starts_at >= ? AND s.starts_at < ?
     ORDER BY s.starts_at`,
    ...ids,
    new Date(new Date().setHours(0, 0, 0, 0)).toISOString(),
    new Date(Date.now() + 7 * 864e5).toISOString(),
  )
  const due = sql.all(
    `SELECT a.id, a.title, a.due_at AS dueAt, b.name AS batchName,
            (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id AND s.status IN ('submitted','resubmitted')) AS pendingReview
     FROM assignments a JOIN batches b ON b.id = a.batch_id WHERE a.batch_id IN (${inList(ids)}) AND a.status = 'published' ORDER BY a.due_at`,
    ...ids,
  )
  res.json({ batches, upcomingClasses: today, assignments: due })
})

/** Student home. */
dashboardRouter.get('/me/dashboard', allow('student'), (req, res) => {
  const ctx = req.ctx!
  const ens = enrollments("e.tenant_id = ? AND e.student_id = ? AND e.status != 'withdrawn'", ctx.tenant.id, ctx.userId)
  const ids = ens.map((e) => e.batchId as string)
  const next = sql.get(
    `SELECT s.id, s.title, s.starts_at AS startsAt, s.duration_min AS durationMin, s.location, b.name AS batchName
     FROM class_sessions s JOIN batches b ON b.id = s.batch_id WHERE s.batch_id IN (${inList(ids)}) AND s.starts_at >= ? ORDER BY s.starts_at LIMIT 1`,
    ...ids,
    iso(),
  )
  const assignments = sql.all(
    `SELECT a.id, a.title, a.due_at AS dueAt, b.name AS batchName,
            (SELECT status FROM submissions s WHERE s.assignment_id = a.id AND s.student_id = ? ORDER BY attempt DESC LIMIT 1) AS myStatus
     FROM assignments a JOIN batches b ON b.id = a.batch_id
     WHERE a.batch_id IN (${inList(ids)}) AND a.status = 'published' ORDER BY a.due_at IS NULL, a.due_at`,
    ctx.userId,
    ...ids,
  )
  const announcements = sql.all(
    `SELECT an.id, an.title, an.body, an.created_at AS createdAt, u.name AS authorName FROM announcements an LEFT JOIN users u ON u.id = an.author_id
     WHERE an.tenant_id = ? AND (an.batch_id IS NULL OR an.batch_id IN (${inList(ids)})) ORDER BY an.pinned DESC, an.created_at DESC LIMIT 5`,
    ctx.tenant.id,
    ...ids,
  )
  res.json({ enrollments: ens, nextClass: next ?? null, assignments, announcements })
})

/** Student "My progress": attendance log, grades, lesson completion. */
dashboardRouter.get('/me/progress', allow('student'), (req, res) => {
  const ctx = req.ctx!
  const ens = enrollments("e.tenant_id = ? AND e.student_id = ? AND e.status != 'withdrawn'", ctx.tenant.id, ctx.userId)
  const ids = ens.map((e) => e.batchId as string)
  const attendance = sql.all(
    `SELECT s.id AS sessionId, s.title, s.starts_at AS startsAt, b.name AS batchName, a.status
     FROM class_sessions s JOIN batches b ON b.id = s.batch_id LEFT JOIN attendance a ON a.session_id = s.id AND a.student_id = ?
     WHERE s.batch_id IN (${inList(ids)}) AND s.starts_at <= ? ORDER BY s.starts_at`,
    ctx.userId,
    ...ids,
    iso(),
  )
  const grades = sql.all(
    `SELECT a.id AS assignmentId, a.title, a.due_at AS dueAt, a.pass_score AS passScore, s.attempt, s.status, s.score, s.feedback,
            s.submitted_at AS submittedAt, s.reviewed_at AS reviewedAt, (SELECT name FROM users r WHERE r.id = s.reviewer_id) AS reviewerName
     FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
       AND s.attempt = (SELECT MAX(attempt) FROM submissions x WHERE x.assignment_id = a.id AND x.student_id = ?)
     WHERE a.batch_id IN (${inList(ids)}) AND a.status != 'draft' ORDER BY a.due_at`,
    ctx.userId,
    ctx.userId,
    ...ids,
  )
  res.json({ enrollments: ens, attendance, grades })
})

/** Student "Fees": own balance and payment history. */
dashboardRouter.get('/me/fees', allow('student'), (req, res) => {
  const ctx = req.ctx!
  const ens = enrollments('e.tenant_id = ? AND e.student_id = ?', ctx.tenant.id, ctx.userId).map((e) => ({
    enrollmentId: e.enrollmentId,
    batchName: e.batchName,
    programName: e.programName,
    feeTotal: e.feeTotal,
    feePaid: e.feePaid,
    feeBalance: e.feeBalance,
    feeDueDate: e.feeDueDate,
    feeStatus: e.feeStatus,
  }))
  const payments = sql.all(
    `SELECT fp.id, fp.amount, fp.method, fp.reference, fp.paid_at AS paidAt, b.name AS batchName
     FROM fee_payments fp JOIN enrollments e ON e.id = fp.enrollment_id JOIN batches b ON b.id = e.batch_id
     WHERE e.tenant_id = ? AND e.student_id = ? ORDER BY fp.paid_at DESC`,
    ctx.tenant.id,
    ctx.userId,
  )
  res.json({ data: ens, payments })
})
