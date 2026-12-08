import { sql } from '../db'
import { isStaff, needFeature, type Ctx } from '../middleware/auth'
import { forbidden, notFound, paymentRequired } from './http'

export type BatchRow = {
  id: string
  tenant_id: string
  program_id: string
  name: string
  start_date: string | null
  end_date: string | null
  schedule: string | null
  capacity: number | null
  status: string
  created_at: string
}

/** Load a batch that belongs to the current tenant. */
export function getBatch(ctx: Ctx, batchId: string) {
  const b = sql.get<BatchRow>('SELECT * FROM batches WHERE id = ? AND tenant_id = ?', batchId, ctx.tenant.id)
  if (!b) throw notFound('Batch')
  return b
}

export function staffRoleInBatch(userId: string, batchId: string) {
  return sql.get<{ role: 'instructor' | 'mentor' }>('SELECT role FROM batch_staff WHERE batch_id = ? AND user_id = ?', batchId, userId)?.role
}

export function isEnrolled(userId: string, batchId: string) {
  return !!sql.get("SELECT 1 FROM enrollments WHERE batch_id = ? AND student_id = ? AND status != 'withdrawn'", batchId, userId)
}

/** Can the caller see this batch at all? (staff, its instructors/mentors, enrolled students) */
export function canView(ctx: Ctx, batchId: string) {
  if (isStaff(ctx)) return true
  if (ctx.role === 'student') return isEnrolled(ctx.userId, batchId)
  return !!staffRoleInBatch(ctx.userId, batchId)
}

/** Can the caller edit course content / attendance / assignments for this batch? */
export function canTeach(ctx: Ctx, batchId: string) {
  return isStaff(ctx) || staffRoleInBatch(ctx.userId, batchId) === 'instructor'
}

/** Can the caller review submissions in this batch? */
export function canReview(ctx: Ctx, batchId: string) {
  return isStaff(ctx) || !!staffRoleInBatch(ctx.userId, batchId)
}

export function assertView(ctx: Ctx, batchId: string) {
  getBatch(ctx, batchId)
  if (!canView(ctx, batchId)) throw notFound('Batch')
}
export function assertTeach(ctx: Ctx, batchId: string) {
  assertView(ctx, batchId)
  if (!canTeach(ctx, batchId)) throw forbidden('Only the batch instructor or academy admins can do this')
}
export function assertReview(ctx: Ctx, batchId: string) {
  assertView(ctx, batchId)
  if (!canReview(ctx, batchId)) throw forbidden('Only mentors and instructors of this batch can review')
}

/** Batches the caller is allowed to see — used to scope list queries. */
export function visibleBatchIds(ctx: Ctx): string[] {
  if (isStaff(ctx)) return sql.all<{ id: string }>('SELECT id FROM batches WHERE tenant_id = ?', ctx.tenant.id).map((r) => r.id)
  if (ctx.role === 'student')
    return sql
      .all<{ batch_id: string }>("SELECT batch_id FROM enrollments WHERE tenant_id = ? AND student_id = ? AND status != 'withdrawn'", ctx.tenant.id, ctx.userId)
      .map((r) => r.batch_id)
  return sql
    .all<{ batch_id: string }>('SELECT bs.batch_id FROM batch_staff bs JOIN batches b ON b.id = bs.batch_id WHERE b.tenant_id = ? AND bs.user_id = ?', ctx.tenant.id, ctx.userId)
    .map((r) => r.batch_id)
}

export const inList = (ids: string[]) => (ids.length ? ids.map(() => '?').join(',') : 'NULL')

/* ---------------------------------------------------------------- plan limits */

/** Students that count toward the plan: active enrollments in upcoming/active batches. Alumni are free. */
export function activeStudentCount(tenantId: string) {
  return (
    sql.get<{ n: number }>(
      `SELECT COUNT(DISTINCT e.student_id) AS n FROM enrollments e JOIN batches b ON b.id = e.batch_id
       WHERE e.tenant_id = ? AND e.status = 'active' AND b.status IN ('upcoming','active')`,
      tenantId,
    )?.n ?? 0
  )
}

export function liveBatchCount(tenantId: string) {
  return sql.get<{ n: number }>("SELECT COUNT(*) AS n FROM batches WHERE tenant_id = ? AND status IN ('upcoming','active')", tenantId)?.n ?? 0
}

/** Throws 402 if adding `extra` new active students would exceed the plan. */
export function assertStudentCapacity(ctx: Ctx, studentId: string | null, extra = 1) {
  if (studentId) {
    // Already counted (active somewhere live) → doesn't add to usage.
    const counted = sql.get(
      `SELECT 1 FROM enrollments e JOIN batches b ON b.id = e.batch_id
       WHERE e.tenant_id = ? AND e.student_id = ? AND e.status = 'active' AND b.status IN ('upcoming','active')`,
      ctx.tenant.id,
      studentId,
    )
    if (counted) return
  }
  const used = activeStudentCount(ctx.tenant.id)
  if (used + extra > ctx.plan.maxStudents)
    throw paymentRequired(`Your ${ctx.plan.name} plan allows up to ${ctx.plan.maxStudents} active students. Upgrade to add more.`, {
      limit: 'students',
      used,
      max: ctx.plan.maxStudents,
      currentPlan: ctx.plan.id,
    })
}

export function assertBatchCapacity(ctx: Ctx) {
  if (ctx.plan.maxBatches === null) return
  const used = liveBatchCount(ctx.tenant.id)
  if (used >= ctx.plan.maxBatches) {
    const err = needFeature('unlimited_batches', ctx.plan)
    err.message = `Your ${ctx.plan.name} plan allows ${ctx.plan.maxBatches} running batch. Upgrade for unlimited batches.`
    err.details = { ...(err.details as object), limit: 'batches', used, max: ctx.plan.maxBatches }
    throw err
  }
}
