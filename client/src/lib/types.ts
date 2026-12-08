import type { PlanId, Role } from './session'

export type FeeStatus = 'paid' | 'partial' | 'due' | 'overdue' | 'none'
export type EnrollmentStatus = 'active' | 'paused' | 'withdrawn' | 'completed'
export type AttStatus = 'present' | 'late' | 'absent' | 'excused'
export type SubStatus = 'submitted' | 'resubmitted' | 'changes_requested' | 'approved'

export type Enrollment = {
  enrollmentId: string
  batchId: string
  batchName: string
  programName: string
  studentId: string
  studentName: string
  studentEmail: string
  status: EnrollmentStatus
  enrolledAt: string
  feeTotal: number
  feePaid: number
  feeBalance: number
  feeDueDate: string | null
  feeStatus: FeeStatus
  lastPaymentAt: string | null
  sessionsHeld: number
  sessionsAttended: number
  sessionsMarked: number
  assignmentsTotal: number
  assignmentsApproved: number
  lessonsTotal: number
  lessonsDone: number
  certificateCode: string | null
  attendanceRate: number | null
  assignmentProgress: number | null
  lessonProgress: number | null
}

export type Student = { id: string; name: string; email: string; memberStatus: string; activated: boolean; joinedAt: string; enrollments: Enrollment[] }

export type Batch = {
  id: string
  name: string
  programId: string
  programName: string
  startDate: string | null
  endDate: string | null
  schedule: string | null
  capacity: number | null
  status: 'upcoming' | 'active' | 'completed' | 'archived'
  studentCount: number
  staff: { userId: string; name: string; role: 'instructor' | 'mentor' }[]
  nextSessionAt: string | null
  stats?: { sessionsTotal: number; sessionsHeld: number; attendanceRate: number | null; assignmentsPublished: number; reviewsPending: number }
}

export type Program = { id: string; name: string; description: string | null; durationWeeks: number | null; defaultFee: number; batchCount: number }

export type Member = { id: string; name: string; email: string; role: Role; status: string; joinedAt: string; activated: boolean; batches: { batchId: string; role: string }[] }

export type Invite = { id: string; email: string; role: Role; batchId: string | null; status: 'pending' | 'accepted' | 'expired'; expiresAt: string; createdAt: string; acceptUrl?: string }

export type Session = {
  id: string
  batchId: string
  title: string
  startsAt: string
  durationMin: number
  location: string | null
  marked: number
  present: number
  late: number
  absent: number
  excused: number
}

export type Lesson = {
  id: string
  moduleId: string
  title: string
  kind: 'lesson' | 'video' | 'reading' | 'lab' | 'quiz'
  content: string | null
  resourceUrl: string | null
  durationMin: number | null
  published: boolean
  position: number
  completed: boolean
}
export type Module = { id: string; title: string; position: number; lessons: Lesson[] }

export type Criterion = { id: string; name: string; description: string | null; weight: number; position: number }

export type Assignment = {
  id: string
  batchId: string
  batchName: string
  moduleId: string | null
  title: string
  brief: string | null
  dueAt: string | null
  passScore: number
  maxAttempts: number | null
  status: 'draft' | 'published' | 'closed'
  studentCount?: number
  submittedCount?: number
  approvedCount?: number
  pendingReview?: number
  rubric?: Criterion[]
  mySubmission?: { id: string; attempt: number; status: SubStatus; score: number | null } | null
}

export type Submission = {
  id: string
  assignmentId: string
  assignmentTitle: string
  batchId: string
  batchName: string
  studentId: string
  studentName: string
  attempt: number
  repoUrl: string | null
  liveUrl: string | null
  commitSha: string | null
  note: string | null
  status: SubStatus
  submittedAt: string
  score: number | null
  feedback: string | null
  reviewerName: string | null
  reviewedAt: string | null
  waitingHours?: number
}

export type Announcement = { id: string; batchId: string | null; batchName: string | null; title: string; body: string; pinned: boolean; createdAt: string; authorName: string | null; authorId: string }

export type Billing = {
  plan: PlanId
  planName: string
  subscribedPlan: string
  interval: 'month' | 'year' | null
  status: string
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  trialEndsAt: string | null
  hasPaymentMethod: boolean
  usage: { activeStudents: number; maxStudents: number; liveBatches: number; maxBatches: number | null }
  features: { id: string; label: string; enabled: boolean }[]
  plans: { id: PlanId; name: string; prices: { month: number; year: number }; limits: { students: number; batches: number | null }; features: { id: string; label: string }[]; summary: string }[]
  stripeConfigured: boolean
}

export type Tenant = {
  id: string
  name: string
  slug: string
  size: string | null
  logoUrl: string | null
  brandColor: string | null
  customDomain: string | null
  plan: PlanId
  features: string[]
  limits: { students: number; batches: number | null }
  role: Role
  integrations?: { discordWebhookUrl: string | null; slackWebhookUrl: string | null }
}

export type List<T> = { data: T[] }
