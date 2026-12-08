import { Router } from 'express'
import { z } from 'zod'
import { id, now, sql, tx } from '../db'
import { assertBatchCapacity, assertTeach, assertView, getBatch, inList, visibleBatchIds } from '../lib/access'
import { badRequest, conflict, must, parse, zDate, zDateTime, zId, zMoney } from '../lib/http'
import { enrollments } from '../lib/metrics'
import { allow, isStaff } from '../middleware/auth'

const staff = allow('owner', 'admin')

/* ============================================================== programs */

export const programsRouter = Router({ mergeParams: true })

const zProgram = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(4000).nullable().optional(),
  durationWeeks: z.number().int().positive().max(520).nullable().optional(),
  defaultFee: zMoney.optional(),
})

programsRouter.get('/', (req, res) => {
  const rows = sql.all(
    `SELECT p.id, p.name, p.description, p.duration_weeks AS durationWeeks, p.default_fee AS defaultFee, p.created_at AS createdAt,
            (SELECT COUNT(*) FROM batches b WHERE b.program_id = p.id) AS batchCount
     FROM programs p WHERE p.tenant_id = ? ORDER BY p.name`,
    req.ctx!.tenant.id,
  )
  res.json({ data: rows })
})

programsRouter.post('/', staff, (req, res) => {
  const b = parse(zProgram, req.body)
  const pid = id()
  sql.insert('programs', { id: pid, tenant_id: req.ctx!.tenant.id, name: b.name, description: b.description, duration_weeks: b.durationWeeks, default_fee: b.defaultFee ?? 0, created_at: now() })
  res.status(201).json({ id: pid, ...b })
})

programsRouter.patch('/:programId', staff, (req, res) => {
  const b = parse(zProgram.partial(), req.body)
  must(sql.get('SELECT 1 FROM programs WHERE id = ? AND tenant_id = ?', req.params.programId, req.ctx!.tenant.id), 'Program')
  sql.update('programs', req.params.programId as string, { name: b.name, description: b.description, duration_weeks: b.durationWeeks, default_fee: b.defaultFee })
  res.json({ ok: true })
})

programsRouter.delete('/:programId', staff, (req, res) => {
  must(sql.get('SELECT 1 FROM programs WHERE id = ? AND tenant_id = ?', req.params.programId, req.ctx!.tenant.id), 'Program')
  if (sql.get("SELECT 1 FROM batches WHERE program_id = ? AND status IN ('upcoming','active')", req.params.programId))
    throw conflict('This program has running batches. Complete or archive them first.')
  sql.run('DELETE FROM programs WHERE id = ?', req.params.programId)
  res.status(204).end()
})

/* =============================================================== batches */

export const batchesRouter = Router({ mergeParams: true })

const zBatch = z.object({
  programId: zId,
  name: z.string().trim().min(1).max(120),
  startDate: zDate.nullable().optional(),
  endDate: zDate.nullable().optional(),
  schedule: z.string().max(200).nullable().optional(),
  capacity: z.number().int().positive().nullable().optional(),
  status: z.enum(['upcoming', 'active', 'completed', 'archived']).optional(),
})

const BATCH_SELECT = /* sql */ `
  SELECT b.id, b.name, b.program_id AS programId, p.name AS programName, b.start_date AS startDate, b.end_date AS endDate,
         b.schedule, b.capacity, b.status, b.created_at AS createdAt,
         (SELECT COUNT(*) FROM enrollments e WHERE e.batch_id = b.id AND e.status = 'active') AS studentCount,
         (SELECT json_group_array(json_object('userId', u.id, 'name', u.name, 'role', bs.role))
            FROM batch_staff bs JOIN users u ON u.id = bs.user_id WHERE bs.batch_id = b.id) AS staff,
         (SELECT MIN(starts_at) FROM class_sessions s WHERE s.batch_id = b.id AND s.starts_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')) AS nextSessionAt
  FROM batches b JOIN programs p ON p.id = b.program_id`

const shapeBatch = (r: Record<string, unknown>) => ({ ...r, staff: JSON.parse(String(r.staff)) })

batchesRouter.get('/', (req, res) => {
  const ctx = req.ctx!
  const q = parse(z.object({ status: z.string().optional(), programId: z.string().optional() }), req.query)
  const ids = visibleBatchIds(ctx)
  const rows = sql
    .all(
      `${BATCH_SELECT} WHERE b.tenant_id = ? AND b.id IN (${inList(ids)}) AND (? IS NULL OR b.status = ?) AND (? IS NULL OR b.program_id = ?)
       ORDER BY CASE b.status WHEN 'active' THEN 0 WHEN 'upcoming' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END, b.start_date DESC`,
      ctx.tenant.id,
      ...ids,
      q.status,
      q.status,
      q.programId,
      q.programId,
    )
    .map(shapeBatch)
  res.json({ data: rows })
})

batchesRouter.post('/', staff, (req, res) => {
  const ctx = req.ctx!
  const b = parse(zBatch, req.body)
  must(sql.get('SELECT 1 FROM programs WHERE id = ? AND tenant_id = ?', b.programId, ctx.tenant.id), 'Program')
  if (!b.status || b.status === 'upcoming' || b.status === 'active') assertBatchCapacity(ctx)
  const bid = id()
  sql.insert('batches', {
    id: bid,
    tenant_id: ctx.tenant.id,
    program_id: b.programId,
    name: b.name,
    start_date: b.startDate,
    end_date: b.endDate,
    schedule: b.schedule,
    capacity: b.capacity,
    status: b.status ?? 'upcoming',
    created_at: now(),
  })
  res.status(201).json(shapeBatch(sql.get(`${BATCH_SELECT} WHERE b.id = ?`, bid)!))
})

batchesRouter.get('/:batchId', (req, res) => {
  const ctx = req.ctx!
  assertView(ctx, req.params.batchId as string)
  const batch = shapeBatch(sql.get(`${BATCH_SELECT} WHERE b.id = ?`, req.params.batchId)!)
  const stats = sql.get(
    `SELECT
       (SELECT COUNT(*) FROM class_sessions WHERE batch_id = ?1) AS sessionsTotal,
       (SELECT COUNT(*) FROM class_sessions WHERE batch_id = ?1 AND starts_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')) AS sessionsHeld,
       (SELECT ROUND(100.0 * SUM(a.status IN ('present','late')) / NULLIF(COUNT(*),0)) FROM attendance a JOIN class_sessions s ON s.id = a.session_id WHERE s.batch_id = ?1) AS attendanceRate,
       (SELECT COUNT(*) FROM assignments WHERE batch_id = ?1 AND status != 'draft') AS assignmentsPublished,
       (SELECT COUNT(*) FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE a.batch_id = ?1 AND s.status IN ('submitted','resubmitted')) AS reviewsPending`,
    req.params.batchId,
  )
  res.json({ ...batch, stats })
})

batchesRouter.patch('/:batchId', staff, (req, res) => {
  const ctx = req.ctx!
  const cur = getBatch(ctx, req.params.batchId as string)
  const b = parse(zBatch.partial(), req.body)
  const reviving = b.status && ['upcoming', 'active'].includes(b.status) && !['upcoming', 'active'].includes(cur.status)
  if (reviving) assertBatchCapacity(ctx)
  if (b.programId) must(sql.get('SELECT 1 FROM programs WHERE id = ? AND tenant_id = ?', b.programId, ctx.tenant.id), 'Program')
  sql.update('batches', cur.id, {
    program_id: b.programId,
    name: b.name,
    start_date: b.startDate,
    end_date: b.endDate,
    schedule: b.schedule,
    capacity: b.capacity,
    status: b.status,
  })
  res.json(shapeBatch(sql.get(`${BATCH_SELECT} WHERE b.id = ?`, cur.id)!))
})

batchesRouter.delete('/:batchId', staff, (req, res) => {
  const ctx = req.ctx!
  const b = getBatch(ctx, req.params.batchId as string)
  if (sql.get('SELECT 1 FROM fee_payments fp JOIN enrollments e ON e.id = fp.enrollment_id WHERE e.batch_id = ?', b.id))
    throw conflict('This batch has fee payments on record. Archive it instead of deleting.')
  sql.run('DELETE FROM batches WHERE id = ?', b.id)
  res.status(204).end()
})

/* ---- staff & roster */

batchesRouter.put('/:batchId/staff/:userId', staff, (req, res) => {
  const ctx = req.ctx!
  const b = getBatch(ctx, req.params.batchId as string)
  const { role } = parse(z.object({ role: z.enum(['instructor', 'mentor']) }), req.body)
  const m = must(sql.get<{ role: string }>('SELECT role FROM memberships WHERE tenant_id = ? AND user_id = ?', ctx.tenant.id, req.params.userId), 'Member')
  if (m.role === 'student') throw badRequest('Students cannot be batch staff')
  sql.run('INSERT OR REPLACE INTO batch_staff (batch_id, user_id, role) VALUES (?, ?, ?)', b.id, req.params.userId, role)
  res.json({ ok: true })
})

batchesRouter.delete('/:batchId/staff/:userId', staff, (req, res) => {
  const b = getBatch(req.ctx!, req.params.batchId as string)
  sql.run('DELETE FROM batch_staff WHERE batch_id = ? AND user_id = ?', b.id, req.params.userId)
  res.status(204).end()
})

batchesRouter.get('/:batchId/roster', allow('owner', 'admin', 'instructor', 'mentor'), (req, res) => {
  const ctx = req.ctx!
  assertView(ctx, req.params.batchId as string)
  let rows = enrollments("e.batch_id = ? AND e.status != 'withdrawn'", req.params.batchId as string)
  // Fee information is for staff only.
  if (!isStaff(ctx)) rows = rows.map(({ feeTotal: _a, feePaid: _b, feeBalance: _c, feeStatus: _d, feeDueDate: _e, lastPaymentAt: _f, ...r }) => r) as typeof rows
  res.json({ data: rows })
})

/* ============================================ curriculum: modules & lessons */

export const curriculumRouter = Router({ mergeParams: true })

const zLesson = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(['lesson', 'video', 'reading', 'lab', 'quiz']).optional(),
  content: z.string().max(50_000).nullable().optional(),
  resourceUrl: z.url().nullable().optional(),
  durationMin: z.number().int().positive().max(1440).nullable().optional(),
  published: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
})

curriculumRouter.get('/batches/:batchId/modules', (req, res) => {
  const ctx = req.ctx!
  const batchId = req.params.batchId as string
  assertView(ctx, batchId)
  const student = ctx.role === 'student'
  const modules = sql.all<{ id: string; title: string; position: number }>('SELECT id, title, position FROM modules WHERE batch_id = ? ORDER BY position, created_at', batchId)
  const lessons = sql.all<Record<string, unknown> & { moduleId: string }>(
    `SELECT l.id, l.module_id AS moduleId, l.title, l.kind, l.content, l.resource_url AS resourceUrl, l.duration_min AS durationMin,
            l.published, l.position, lp.completed_at AS completedAt
     FROM lessons l JOIN modules m ON m.id = l.module_id
     LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.student_id = ?
     WHERE m.batch_id = ? AND (? = 0 OR l.published = 1) ORDER BY l.position, l.created_at`,
    ctx.userId,
    batchId,
    student ? 1 : 0,
  )
  const by = Map.groupBy(lessons, (l) => l.moduleId)
  res.json({
    data: modules.map((m) => ({ ...m, lessons: (by.get(m.id) ?? []).map((l) => ({ ...l, published: !!l.published, completed: !!l.completedAt })) })),
  })
})

curriculumRouter.post('/batches/:batchId/modules', (req, res) => {
  const ctx = req.ctx!
  assertTeach(ctx, req.params.batchId as string)
  const b = parse(z.object({ title: z.string().trim().min(1).max(200), position: z.number().int().min(0).optional() }), req.body)
  const pos = b.position ?? (sql.get<{ n: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM modules WHERE batch_id = ?', req.params.batchId)!.n)
  const mid = id()
  sql.insert('modules', { id: mid, tenant_id: ctx.tenant.id, batch_id: req.params.batchId as string, title: b.title, position: pos, created_at: now() })
  res.status(201).json({ id: mid, title: b.title, position: pos, lessons: [] })
})

function loadModule(ctx: NonNullable<Express.Request['ctx']>, moduleId: string) {
  const m = must(sql.get<{ id: string; batch_id: string }>('SELECT id, batch_id FROM modules WHERE id = ? AND tenant_id = ?', moduleId, ctx.tenant.id), 'Module')
  assertTeach(ctx, m.batch_id)
  return m
}

curriculumRouter.patch('/modules/:moduleId', (req, res) => {
  const m = loadModule(req.ctx!, req.params.moduleId as string)
  const b = parse(z.object({ title: z.string().trim().min(1).max(200).optional(), position: z.number().int().min(0).optional() }), req.body)
  sql.update('modules', m.id, b)
  res.json({ ok: true })
})

curriculumRouter.delete('/modules/:moduleId', (req, res) => {
  const m = loadModule(req.ctx!, req.params.moduleId as string)
  sql.run('DELETE FROM modules WHERE id = ?', m.id)
  res.status(204).end()
})

/** Reorder modules (and optionally lessons inside them) in one call. */
curriculumRouter.put('/batches/:batchId/modules/order', (req, res) => {
  const ctx = req.ctx!
  assertTeach(ctx, req.params.batchId as string)
  const b = parse(z.object({ modules: z.array(z.object({ id: zId, lessonIds: z.array(zId).optional() })) }), req.body)
  tx(() =>
    b.modules.forEach((m, i) => {
      sql.run('UPDATE modules SET position = ? WHERE id = ? AND batch_id = ?', i, m.id, req.params.batchId)
      m.lessonIds?.forEach((lid, j) => sql.run('UPDATE lessons SET position = ?, module_id = ? WHERE id = ? AND tenant_id = ?', j, m.id, lid, ctx.tenant.id))
    }),
  )
  res.json({ ok: true })
})

curriculumRouter.post('/modules/:moduleId/lessons', (req, res) => {
  const ctx = req.ctx!
  const m = loadModule(ctx, req.params.moduleId as string)
  const b = parse(zLesson, req.body)
  const pos = b.position ?? (sql.get<{ n: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM lessons WHERE module_id = ?', m.id)!.n)
  const lid = id()
  sql.insert('lessons', {
    id: lid,
    tenant_id: ctx.tenant.id,
    module_id: m.id,
    title: b.title,
    kind: b.kind ?? 'lesson',
    content: b.content,
    resource_url: b.resourceUrl,
    duration_min: b.durationMin,
    published: b.published ?? false,
    position: pos,
    created_at: now(),
  })
  res.status(201).json({ id: lid, moduleId: m.id, ...b, position: pos })
})

function loadLesson(ctx: NonNullable<Express.Request['ctx']>, lessonId: string) {
  return must(
    sql.get<{ id: string; batch_id: string; published: number }>(
      'SELECT l.id, m.batch_id, l.published FROM lessons l JOIN modules m ON m.id = l.module_id WHERE l.id = ? AND l.tenant_id = ?',
      lessonId,
      ctx.tenant.id,
    ),
    'Lesson',
  )
}

curriculumRouter.patch('/lessons/:lessonId', (req, res) => {
  const ctx = req.ctx!
  const l = loadLesson(ctx, req.params.lessonId as string)
  assertTeach(ctx, l.batch_id)
  const b = parse(zLesson.partial().extend({ moduleId: zId.optional() }), req.body)
  if (b.moduleId) must(sql.get('SELECT 1 FROM modules WHERE id = ? AND batch_id = ?', b.moduleId, l.batch_id), 'Module')
  sql.update('lessons', l.id, {
    module_id: b.moduleId,
    title: b.title,
    kind: b.kind,
    content: b.content,
    resource_url: b.resourceUrl,
    duration_min: b.durationMin,
    published: b.published,
    position: b.position,
  })
  res.json({ ok: true })
})

curriculumRouter.delete('/lessons/:lessonId', (req, res) => {
  const ctx = req.ctx!
  const l = loadLesson(ctx, req.params.lessonId as string)
  assertTeach(ctx, l.batch_id)
  sql.run('DELETE FROM lessons WHERE id = ?', l.id)
  res.status(204).end()
})

/** Student marks a lesson done (or undone with DELETE). */
curriculumRouter.post('/lessons/:lessonId/complete', allow('student'), (req, res) => {
  const ctx = req.ctx!
  const l = loadLesson(ctx, req.params.lessonId as string)
  assertView(ctx, l.batch_id)
  if (!l.published) throw badRequest('This lesson is not published yet')
  sql.run('INSERT OR IGNORE INTO lesson_progress (lesson_id, student_id, completed_at) VALUES (?, ?, ?)', l.id, ctx.userId, now())
  res.json({ completed: true })
})

curriculumRouter.delete('/lessons/:lessonId/complete', allow('student'), (req, res) => {
  const ctx = req.ctx!
  const l = loadLesson(ctx, req.params.lessonId as string)
  sql.run('DELETE FROM lesson_progress WHERE lesson_id = ? AND student_id = ?', l.id, ctx.userId)
  res.json({ completed: false })
})

/* ================================================ class sessions & attendance */

export const sessionsRouter = Router({ mergeParams: true })

const zSession = z.object({
  title: z.string().trim().min(1).max(200),
  startsAt: zDateTime,
  durationMin: z.number().int().positive().max(1440).optional(),
  location: z.string().max(300).nullable().optional(),
})

const SESSION_SELECT = /* sql */ `
  SELECT s.id, s.batch_id AS batchId, s.title, s.starts_at AS startsAt, s.duration_min AS durationMin, s.location,
         (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id) AS marked,
         (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'present') AS present,
         (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'late') AS late,
         (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'absent') AS absent,
         (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'excused') AS excused
  FROM class_sessions s`

sessionsRouter.get('/batches/:batchId/sessions', (req, res) => {
  const ctx = req.ctx!
  assertView(ctx, req.params.batchId as string)
  const q = parse(z.object({ from: z.string().optional(), to: z.string().optional() }), req.query)
  const rows = sql.all(
    `${SESSION_SELECT} WHERE s.batch_id = ? AND (? IS NULL OR s.starts_at >= ?) AND (? IS NULL OR s.starts_at < ?) ORDER BY s.starts_at`,
    req.params.batchId,
    q.from,
    q.from,
    q.to,
    q.to,
  )
  res.json({ data: rows })
})

sessionsRouter.post('/batches/:batchId/sessions', (req, res) => {
  const ctx = req.ctx!
  assertTeach(ctx, req.params.batchId as string)
  const b = parse(zSession.extend({ repeatWeeks: z.number().int().min(1).max(52).optional() }), req.body)
  const ids = tx(() =>
    Array.from({ length: b.repeatWeeks ?? 1 }, (_, i) => {
      const sid = id()
      const starts = new Date(new Date(b.startsAt).getTime() + i * 7 * 864e5).toISOString()
      sql.insert('class_sessions', { id: sid, tenant_id: ctx.tenant.id, batch_id: req.params.batchId as string, title: b.title, starts_at: starts, duration_min: b.durationMin ?? 90, location: b.location, created_at: now() })
      return sid
    }),
  )
  res.status(201).json({ data: sql.all(`${SESSION_SELECT} WHERE s.id IN (${inList(ids)}) ORDER BY s.starts_at`, ...ids) })
})

function loadSession(ctx: NonNullable<Express.Request['ctx']>, sessionId: string) {
  return must(sql.get<{ id: string; batch_id: string }>('SELECT id, batch_id FROM class_sessions WHERE id = ? AND tenant_id = ?', sessionId, ctx.tenant.id), 'Class')
}

sessionsRouter.patch('/sessions/:sessionId', (req, res) => {
  const ctx = req.ctx!
  const s = loadSession(ctx, req.params.sessionId as string)
  assertTeach(ctx, s.batch_id)
  const b = parse(zSession.partial(), req.body)
  sql.update('class_sessions', s.id, { title: b.title, starts_at: b.startsAt, duration_min: b.durationMin, location: b.location })
  res.json(sql.get(`${SESSION_SELECT} WHERE s.id = ?`, s.id))
})

sessionsRouter.delete('/sessions/:sessionId', (req, res) => {
  const ctx = req.ctx!
  const s = loadSession(ctx, req.params.sessionId as string)
  assertTeach(ctx, s.batch_id)
  sql.run('DELETE FROM class_sessions WHERE id = ?', s.id)
  res.status(204).end()
})

/** Roster with each student's mark for this class (null = not marked yet). */
sessionsRouter.get('/sessions/:sessionId/attendance', allow('owner', 'admin', 'instructor', 'mentor'), (req, res) => {
  const ctx = req.ctx!
  const s = loadSession(ctx, req.params.sessionId as string)
  assertView(ctx, s.batch_id)
  const rows = sql.all(
    `SELECT u.id AS studentId, u.name, u.email, a.status, a.marked_at AS markedAt
     FROM enrollments e JOIN users u ON u.id = e.student_id
     LEFT JOIN attendance a ON a.session_id = ? AND a.student_id = e.student_id
     WHERE e.batch_id = ? AND e.status = 'active' ORDER BY u.name`,
    s.id,
    s.batch_id,
  )
  res.json({ session: sql.get(`${SESSION_SELECT} WHERE s.id = ?`, s.id), data: rows })
})

/** Save attendance for many students at once (idempotent). */
sessionsRouter.put('/sessions/:sessionId/attendance', (req, res) => {
  const ctx = req.ctx!
  const s = loadSession(ctx, req.params.sessionId as string)
  assertTeach(ctx, s.batch_id)
  const b = parse(z.object({ records: z.array(z.object({ studentId: zId, status: z.enum(['present', 'late', 'absent', 'excused']) })).min(1) }), req.body)
  const enrolled = new Set(
    sql.all<{ student_id: string }>("SELECT student_id FROM enrollments WHERE batch_id = ? AND status = 'active'", s.batch_id).map((r) => r.student_id),
  )
  const bad = b.records.filter((r) => !enrolled.has(r.studentId))
  if (bad.length) throw badRequest('Some students are not enrolled in this batch', { studentIds: bad.map((r) => r.studentId) })
  tx(() =>
    b.records.forEach((r) =>
      sql.run(
        `INSERT INTO attendance (session_id, student_id, status, marked_by, marked_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (session_id, student_id) DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, marked_at = excluded.marked_at`,
        s.id,
        r.studentId,
        r.status,
        ctx.userId,
        now(),
      ),
    ),
  )
  res.json(sql.get(`${SESSION_SELECT} WHERE s.id = ?`, s.id))
})
