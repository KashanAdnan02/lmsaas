import { sql } from '../db'

export type FeeStatus = 'paid' | 'partial' | 'due' | 'overdue' | 'none'

export function feeStatus(total: number, paid: number, dueDate: string | null): FeeStatus {
  if (total <= 0) return 'none'
  if (paid >= total) return 'paid'
  if (dueDate && dueDate < new Date().toISOString().slice(0, 10)) return 'overdue'
  return paid > 0 ? 'partial' : 'due'
}

/** Rich enrollment rows (fees, attendance, assignments, lessons) — the building block of most list screens. */
export const ENROLLMENT_SELECT = /* sql */ `
  SELECT e.id AS enrollmentId, e.batch_id AS batchId, b.name AS batchName, p.name AS programName,
         e.student_id AS studentId, u.name AS studentName, u.email AS studentEmail,
         e.status, e.enrolled_at AS enrolledAt, e.fee_total AS feeTotal, e.fee_due_date AS feeDueDate,
         COALESCE((SELECT SUM(amount) FROM fee_payments fp WHERE fp.enrollment_id = e.id), 0) AS feePaid,
         (SELECT MAX(paid_at) FROM fee_payments fp WHERE fp.enrollment_id = e.id) AS lastPaymentAt,
         (SELECT COUNT(*) FROM class_sessions s WHERE s.batch_id = e.batch_id AND s.starts_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')) AS sessionsHeld,
         (SELECT COUNT(*) FROM attendance a JOIN class_sessions s ON s.id = a.session_id
            WHERE s.batch_id = e.batch_id AND a.student_id = e.student_id AND a.status IN ('present','late')) AS sessionsAttended,
         (SELECT COUNT(*) FROM attendance a JOIN class_sessions s ON s.id = a.session_id
            WHERE s.batch_id = e.batch_id AND a.student_id = e.student_id) AS sessionsMarked,
         (SELECT COUNT(*) FROM assignments asg WHERE asg.batch_id = e.batch_id AND asg.status != 'draft') AS assignmentsTotal,
         (SELECT COUNT(DISTINCT s.assignment_id) FROM submissions s JOIN assignments asg ON asg.id = s.assignment_id
            WHERE asg.batch_id = e.batch_id AND s.student_id = e.student_id AND s.status = 'approved') AS assignmentsApproved,
         (SELECT COUNT(*) FROM lessons l JOIN modules m ON m.id = l.module_id WHERE m.batch_id = e.batch_id AND l.published = 1) AS lessonsTotal,
         (SELECT COUNT(*) FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id JOIN modules m ON m.id = l.module_id
            WHERE m.batch_id = e.batch_id AND lp.student_id = e.student_id) AS lessonsDone,
         (SELECT c.code FROM certificates c WHERE c.enrollment_id = e.id AND c.revoked_at IS NULL) AS certificateCode
  FROM enrollments e
  JOIN batches b ON b.id = e.batch_id
  JOIN programs p ON p.id = b.program_id
  JOIN users u ON u.id = e.student_id
`

type RawEnrollment = {
  enrollmentId: string
  batchId: string
  batchName: string
  programName: string
  studentId: string
  studentName: string
  studentEmail: string
  status: 'active' | 'paused' | 'withdrawn' | 'completed'
  enrolledAt: string
  lastPaymentAt: string | null
  sessionsHeld: number
  certificateCode: string | null
  feeTotal: number
  feePaid: number
  feeDueDate: string | null
  sessionsMarked: number
  sessionsAttended: number
  assignmentsTotal: number
  assignmentsApproved: number
  lessonsTotal: number
  lessonsDone: number
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((100 * a) / b) : null)

export function shapeEnrollment(r: RawEnrollment) {
  return {
    ...r,
    feeBalance: Math.max(0, r.feeTotal - r.feePaid),
    feeStatus: feeStatus(r.feeTotal, r.feePaid, r.feeDueDate),
    attendanceRate: pct(r.sessionsAttended, r.sessionsMarked),
    assignmentProgress: pct(r.assignmentsApproved, r.assignmentsTotal),
    lessonProgress: pct(r.lessonsDone, r.lessonsTotal),
  }
}

export function enrollments(where: string, ...params: (string | number | null)[]) {
  return sql.all<RawEnrollment>(`${ENROLLMENT_SELECT} WHERE ${where} ORDER BY u.name`, ...params).map(shapeEnrollment)
}

export function csv(rows: Record<string, unknown>[], columns: string[]) {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    // Neutralise spreadsheet formula injection
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\n')
}
