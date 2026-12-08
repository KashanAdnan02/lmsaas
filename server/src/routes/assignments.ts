import { Router } from 'express'
import { z } from 'zod'
import { id, now, sql, tx } from '../db'
import { assertReview, assertTeach, assertView, canReview, inList, visibleBatchIds } from '../lib/access'
import { badRequest, conflict, forbidden, must, parse, zDateTime, zId } from '../lib/http'
import { allow, type Ctx } from '../middleware/auth'

export const assignmentsRouter = Router({ mergeParams: true })

/** Rubric levels: Missing / Partial / Good / Excellent → share of the criterion weight. */
export const LEVELS = ['Missing', 'Partial', 'Good', 'Excellent'] as const
const FACTOR = [0, 0.4, 0.75, 1]

type AssignmentRow = {
  id: string
  tenant_id: string
  batch_id: string
  module_id: string | null
  title: string
  brief: string | null
  due_at: string | null
  pass_score: number
  max_attempts: number | null
  status: 'draft' | 'published' | 'closed'
  created_at: string
}

const zCriterion = z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(1000).nullable().optional(), weight: z.number().int().min(1).max(100) })
const zRubric = z
  .array(zCriterion)
  .min(1)
  .max(20)
  .refine((r) => r.reduce((s, c) => s + c.weight, 0) === 100, 'Rubric weights must add up to 100')

const zAssignment = z.object({
  batchId: zId,
  moduleId: zId.nullable().optional(),
  title: z.string().trim().min(1).max(200),
  brief: z.string().max(50_000).nullable().optional(),
  dueAt: zDateTime.nullable().optional(),
  passScore: z.number().int().min(0).max(100).optional(),
  maxAttempts: z.number().int().min(1).max(20).nullable().optional(),
  status: z.enum(['draft', 'published', 'closed']).optional(),
  rubric: zRubric.optional(),
})

function rubricOf(assignmentId: string) {
  return sql.all('SELECT id, name, description, weight, position FROM rubric_criteria WHERE assignment_id = ? ORDER BY position', assignmentId)
}

function saveRubric(assignmentId: string, rubric: z.infer<typeof zRubric>) {
  if (sql.get('SELECT 1 FROM submission_scores ss JOIN submissions s ON s.id = ss.submission_id WHERE s.assignment_id = ?', assignmentId))
    throw conflict('Submissions have already been scored with this rubric, so it can no longer be changed')
  sql.run('DELETE FROM rubric_criteria WHERE assignment_id = ?', assignmentId)
  rubric.forEach((c, i) => sql.insert('rubric_criteria', { id: id(), assignment_id: assignmentId, name: c.name, description: c.description, weight: c.weight, position: i }))
}

const ASSIGNMENT_SELECT = /* sql */ `
  SELECT a.id, a.batch_id AS batchId, b.name AS batchName, a.module_id AS moduleId, a.title, a.brief, a.due_at AS dueAt,
         a.pass_score AS passScore, a.max_attempts AS maxAttempts, a.status, a.created_at AS createdAt,
         (SELECT COUNT(*) FROM enrollments e WHERE e.batch_id = a.batch_id AND e.status = 'active') AS studentCount,
         (SELECT COUNT(DISTINCT student_id) FROM submissions s WHERE s.assignment_id = a.id) AS submittedCount,
         (SELECT COUNT(DISTINCT student_id) FROM submissions s WHERE s.assignment_id = a.id AND s.status = 'approved') AS approvedCount,
         (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id AND s.status IN ('submitted','resubmitted')) AS pendingReview
  FROM assignments a JOIN batches b ON b.id = a.batch_id`

function loadAssignment(ctx: Ctx, assignmentId: string) {
  const a = must(sql.get<AssignmentRow>('SELECT * FROM assignments WHERE id = ? AND tenant_id = ?', assignmentId, ctx.tenant.id), 'Assignment')
  assertView(ctx, a.batch_id)
  if (ctx.role === 'student' && a.status === 'draft') throw must(null, 'Assignment')
  return a
}

/** The student's own latest attempt for an assignment. */
function latestAttempt(assignmentId: string, studentId: string) {
  return sql.get<{ id: string; attempt: number; status: string; score: number | null; feedback: string | null; submitted_at: string }>(
    'SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ? ORDER BY attempt DESC LIMIT 1',
    assignmentId,
    studentId,
  )
}

assignmentsRouter.get('/assignments', (req, res) => {
  const ctx = req.ctx!
  const q = parse(z.object({ batchId: z.string().optional(), status: z.string().optional() }), req.query)
  const ids = visibleBatchIds(ctx)
  const rows = sql.all<Record<string, unknown> & { id: string }>(
    `${ASSIGNMENT_SELECT} WHERE a.tenant_id = ? AND a.batch_id IN (${inList(ids)}) AND (? IS NULL OR a.batch_id = ?) AND (? IS NULL OR a.status = ?)
     ${ctx.role === 'student' ? "AND a.status != 'draft'" : ''} ORDER BY a.due_at IS NULL, a.due_at`,
    ctx.tenant.id,
    ...ids,
    q.batchId,
    q.batchId,
    q.status,
    q.status,
  )
  if (ctx.role === 'student') {
    res.json({
      data: rows.map(({ submittedCount: _s, approvedCount: _a, pendingReview: _p, studentCount: _c, ...r }) => {
        const mine = latestAttempt(r.id, ctx.userId)
        return { ...r, mySubmission: mine ? { id: mine.id, attempt: mine.attempt, status: mine.status, score: mine.score } : null }
      }),
    })
    return
  }
  res.json({ data: rows })
})

assignmentsRouter.post('/assignments', (req, res) => {
  const ctx = req.ctx!
  const b = parse(zAssignment, req.body)
  assertTeach(ctx, b.batchId)
  if (b.moduleId) must(sql.get('SELECT 1 FROM modules WHERE id = ? AND batch_id = ?', b.moduleId, b.batchId), 'Module')
  if (b.status && b.status !== 'draft' && !b.rubric) throw badRequest('Add a rubric before publishing')
  const aid = id()
  tx(() => {
    sql.insert('assignments', {
      id: aid,
      tenant_id: ctx.tenant.id,
      batch_id: b.batchId,
      module_id: b.moduleId,
      title: b.title,
      brief: b.brief,
      due_at: b.dueAt,
      pass_score: b.passScore ?? 60,
      max_attempts: b.maxAttempts,
      status: b.status ?? 'draft',
      created_by: ctx.userId,
      created_at: now(),
    })
    if (b.rubric) saveRubric(aid, b.rubric)
  })
  res.status(201).json({ ...sql.get(`${ASSIGNMENT_SELECT} WHERE a.id = ?`, aid), rubric: rubricOf(aid) })
})

assignmentsRouter.get('/assignments/:assignmentId', (req, res) => {
  const ctx = req.ctx!
  const a = loadAssignment(ctx, req.params.assignmentId as string)
  const base = { ...sql.get(`${ASSIGNMENT_SELECT} WHERE a.id = ?`, a.id), rubric: rubricOf(a.id), levels: LEVELS }
  if (ctx.role === 'student') {
    const attempts = sql.all(
      `SELECT id, attempt, repo_url AS repoUrl, live_url AS liveUrl, commit_sha AS commitSha, note, status, submitted_at AS submittedAt,
              score, feedback, reviewed_at AS reviewedAt FROM submissions WHERE assignment_id = ? AND student_id = ? ORDER BY attempt DESC`,
      a.id,
      ctx.userId,
    )
    res.json({ ...base, myAttempts: attempts })
    return
  }
  res.json(base)
})

assignmentsRouter.patch('/assignments/:assignmentId', (req, res) => {
  const ctx = req.ctx!
  const a = loadAssignment(ctx, req.params.assignmentId as string)
  assertTeach(ctx, a.batch_id)
  const b = parse(zAssignment.omit({ batchId: true }).partial(), req.body)
  tx(() => {
    if (b.rubric) saveRubric(a.id, b.rubric)
    if (b.status && b.status !== 'draft' && !rubricOf(a.id).length) throw badRequest('Add a rubric before publishing')
    sql.update('assignments', a.id, {
      module_id: b.moduleId,
      title: b.title,
      brief: b.brief,
      due_at: b.dueAt,
      pass_score: b.passScore,
      max_attempts: b.maxAttempts,
      status: b.status,
    })
  })
  res.json({ ...sql.get(`${ASSIGNMENT_SELECT} WHERE a.id = ?`, a.id), rubric: rubricOf(a.id) })
})

assignmentsRouter.delete('/assignments/:assignmentId', (req, res) => {
  const ctx = req.ctx!
  const a = loadAssignment(ctx, req.params.assignmentId as string)
  assertTeach(ctx, a.batch_id)
  if (sql.get('SELECT 1 FROM submissions WHERE assignment_id = ?', a.id)) throw conflict('Students have submitted work. Close the assignment instead of deleting it.')
  sql.run('DELETE FROM assignments WHERE id = ?', a.id)
  res.status(204).end()
})

/* ============================================================ submissions */

const SUBMISSION_SELECT = /* sql */ `
  SELECT s.id, s.assignment_id AS assignmentId, a.title AS assignmentTitle, a.batch_id AS batchId, b.name AS batchName,
         s.student_id AS studentId, u.name AS studentName, s.attempt, s.repo_url AS repoUrl, s.live_url AS liveUrl,
         s.commit_sha AS commitSha, s.note, s.status, s.submitted_at AS submittedAt, s.score, s.feedback,
         s.reviewer_id AS reviewerId, r.name AS reviewerName, s.reviewed_at AS reviewedAt
  FROM submissions s
  JOIN assignments a ON a.id = s.assignment_id
  JOIN batches b ON b.id = a.batch_id
  JOIN users u ON u.id = s.student_id
  LEFT JOIN users r ON r.id = s.reviewer_id`

/** All submissions for an assignment (latest attempt per student by default). */
assignmentsRouter.get('/assignments/:assignmentId/submissions', allow('owner', 'admin', 'instructor', 'mentor'), (req, res) => {
  const ctx = req.ctx!
  const a = loadAssignment(ctx, req.params.assignmentId as string)
  assertReview(ctx, a.batch_id)
  const all = req.query.all === 'true'
  const rows = sql.all(
    `${SUBMISSION_SELECT} WHERE s.assignment_id = ? ${all ? '' : 'AND s.attempt = (SELECT MAX(attempt) FROM submissions x WHERE x.assignment_id = s.assignment_id AND x.student_id = s.student_id)'}
     ORDER BY s.submitted_at`,
    a.id,
  )
  // Students who haven't submitted yet
  const missing = sql.all(
    `SELECT u.id AS studentId, u.name AS studentName FROM enrollments e JOIN users u ON u.id = e.student_id
     WHERE e.batch_id = ? AND e.status = 'active' AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id = ? AND s.student_id = e.student_id)
     ORDER BY u.name`,
    a.batch_id,
    a.id,
  )
  res.json({ data: rows, notSubmitted: missing })
})

/** Student submits (or resubmits after changes were requested). */
assignmentsRouter.post('/assignments/:assignmentId/submissions', allow('student'), (req, res) => {
  const ctx = req.ctx!
  const a = loadAssignment(ctx, req.params.assignmentId as string)
  if (a.status !== 'published') throw conflict(a.status === 'closed' ? 'This assignment is closed' : 'This assignment is not open yet')
  const b = parse(
    z
      .object({
        repoUrl: z.url().max(500).optional(),
        liveUrl: z.url().max(500).nullable().optional(),
        commitSha: z
          .string()
          .regex(/^[0-9a-f]{7,40}$/i, 'Not a valid commit hash')
          .optional(),
        note: z.string().max(5000).nullable().optional(),
      })
      .refine((v) => v.repoUrl || v.liveUrl, 'Add a repository or live URL'),
    req.body,
  )
  const last = latestAttempt(a.id, ctx.userId)
  if (last && (last.status === 'submitted' || last.status === 'resubmitted')) throw conflict('Your last attempt is still waiting for review')
  if (last?.status === 'approved') throw conflict('This assignment is already approved')
  const attempt = (last?.attempt ?? 0) + 1
  if (a.max_attempts && attempt > a.max_attempts) throw conflict(`You have used all ${a.max_attempts} attempts`)
  const sid = id()
  sql.insert('submissions', {
    id: sid,
    tenant_id: ctx.tenant.id,
    assignment_id: a.id,
    student_id: ctx.userId,
    attempt,
    repo_url: b.repoUrl,
    live_url: b.liveUrl,
    commit_sha: b.commitSha,
    note: b.note,
    status: attempt > 1 ? 'resubmitted' : 'submitted',
    submitted_at: now(),
  })
  res.status(201).json(sql.get(`${SUBMISSION_SELECT} WHERE s.id = ?`, sid))
})

/* ============================================================== reviews */

/** Mentor review queue — submissions waiting in batches the caller reviews. */
assignmentsRouter.get('/reviews/queue', allow('owner', 'admin', 'instructor', 'mentor'), (req, res) => {
  const ctx = req.ctx!
  const q = parse(z.object({ filter: z.enum(['todo', 'resubmitted', 'done']).optional(), assignmentId: z.string().optional(), batchId: z.string().optional() }), req.query)
  const ids = visibleBatchIds(ctx)
  const status =
    q.filter === 'done' ? "s.status IN ('approved','changes_requested')" : q.filter === 'resubmitted' ? "s.status = 'resubmitted'" : "s.status IN ('submitted','resubmitted')"
  const rows = sql.all<Record<string, unknown> & { submittedAt: string }>(
    `${SUBMISSION_SELECT} WHERE s.tenant_id = ? AND a.batch_id IN (${inList(ids)}) AND ${status}
       AND (? IS NULL OR s.assignment_id = ?) AND (? IS NULL OR a.batch_id = ?)
     ORDER BY ${q.filter === 'done' ? 's.reviewed_at DESC LIMIT 200' : 's.submitted_at ASC'}`,
    ctx.tenant.id,
    ...ids,
    q.assignmentId,
    q.assignmentId,
    q.batchId,
    q.batchId,
  )
  const counts = sql.get(
    `SELECT SUM(s.status IN ('submitted','resubmitted')) AS todo, SUM(s.status = 'resubmitted') AS resubmitted,
            MIN(CASE WHEN s.status IN ('submitted','resubmitted') THEN s.submitted_at END) AS oldestWaiting,
            SUM(s.reviewed_at >= ? AND s.reviewer_id = ?) AS reviewedByMeThisWeek,
            AVG(CASE WHEN s.reviewed_at >= ? THEN (julianday(s.reviewed_at) - julianday(s.submitted_at)) * 24 END) AS avgTurnaroundHours
     FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.tenant_id = ? AND a.batch_id IN (${inList(ids)})`,
    new Date(Date.now() - 7 * 864e5).toISOString(),
    ctx.userId,
    new Date(Date.now() - 7 * 864e5).toISOString(),
    ctx.tenant.id,
    ...ids,
  )
  const t = Date.now()
  res.json({
    stats: counts,
    data: rows.map((r) => ({ ...r, waitingHours: Math.round((t - Date.parse(r.submittedAt)) / 36e5) })),
  })
})

function loadSubmission(ctx: Ctx, submissionId: string) {
  const s = must(
    sql.get<{ id: string; assignment_id: string; student_id: string; batch_id: string; status: string; attempt: number }>(
      'SELECT s.id, s.assignment_id, s.student_id, a.batch_id, s.status, s.attempt FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.id = ? AND s.tenant_id = ?',
      submissionId,
      ctx.tenant.id,
    ),
    'Submission',
  )
  if (ctx.role === 'student' ? s.student_id !== ctx.userId : !canReview(ctx, s.batch_id)) throw must(null, 'Submission')
  return s
}

assignmentsRouter.get('/submissions/:submissionId', (req, res) => {
  const ctx = req.ctx!
  const s = loadSubmission(ctx, req.params.submissionId as string)
  const rubric = rubricOf(s.assignment_id) as { id: string; weight: number }[]
  const scores = sql.all<{ criterionId: string; level: number; points: number }>(
    'SELECT criterion_id AS criterionId, level, points FROM submission_scores WHERE submission_id = ?',
    s.id,
  )
  const previous = sql.all(
    `SELECT s.id, s.attempt, s.status, s.score, s.feedback, s.submitted_at AS submittedAt, s.reviewed_at AS reviewedAt, r.name AS reviewerName
     FROM submissions s LEFT JOIN users r ON r.id = s.reviewer_id
     WHERE s.assignment_id = ? AND s.student_id = ? AND s.attempt < ? ORDER BY s.attempt DESC`,
    s.assignment_id,
    s.student_id,
    s.attempt,
  )
  res.json({ ...sql.get(`${SUBMISSION_SELECT} WHERE s.id = ?`, s.id), rubric, levels: LEVELS, scores, previousAttempts: previous })
})

/**
 * Score a submission against the rubric and approve or request changes.
 * Score = Σ weight × [0, 0.4, 0.75, 1][level], rounded per criterion.
 */
assignmentsRouter.post('/submissions/:submissionId/review', allow('owner', 'admin', 'instructor', 'mentor'), (req, res) => {
  const ctx = req.ctx!
  const s = loadSubmission(ctx, req.params.submissionId as string)
  if (s.status !== 'submitted' && s.status !== 'resubmitted') throw conflict('This attempt has already been reviewed')
  const b = parse(
    z.object({
      scores: z.array(z.object({ criterionId: zId, level: z.number().int().min(0).max(3) })),
      feedback: z.string().trim().min(1, 'Write some feedback for the student').max(20_000),
      decision: z.enum(['approve', 'request_changes']),
    }),
    req.body,
  )
  const rubric = rubricOf(s.assignment_id) as { id: string; weight: number }[]
  const given = new Map(b.scores.map((x) => [x.criterionId, x.level]))
  const missing = rubric.filter((c) => !given.has(c.id))
  if (missing.length) throw badRequest('Score every rubric criterion', { missing: missing.map((c) => c.id) })
  if (b.scores.some((x) => !rubric.find((c) => c.id === x.criterionId))) throw badRequest('Unknown rubric criterion')
  const rows = rubric.map((c) => ({ criterionId: c.id, level: given.get(c.id)!, points: Math.round(c.weight * FACTOR[given.get(c.id)!]) }))
  const total = rows.reduce((t, r) => t + r.points, 0)
  if (ctx.userId === s.student_id) throw forbidden('You cannot review your own work')
  tx(() => {
    rows.forEach((r) =>
      sql.run('INSERT OR REPLACE INTO submission_scores (submission_id, criterion_id, level, points) VALUES (?, ?, ?, ?)', s.id, r.criterionId, r.level, r.points),
    )
    sql.update('submissions', s.id, {
      score: total,
      feedback: b.feedback,
      status: b.decision === 'approve' ? 'approved' : 'changes_requested',
      reviewer_id: ctx.userId,
      reviewed_at: now(),
    })
  })
  res.json(sql.get(`${SUBMISSION_SELECT} WHERE s.id = ?`, s.id))
})
