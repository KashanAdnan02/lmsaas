import type { Tone } from '../components/ui'
import type { AttStatus, EnrollmentStatus, FeeStatus, SubStatus } from './types'

export const money = (n: number | null | undefined) => `Rs ${(n ?? 0).toLocaleString('en-US')}`
export const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0 })}`
export const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n}%`)

const d = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s)
export const date = (s: string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) =>
  s ? d(s).toLocaleDateString('en-US', opts) : '—'
export const shortDate = (s: string | null | undefined) => date(s, { month: 'short', day: 'numeric' })
export const time = (s: string) => d(s).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
export const dateTime = (s: string | null | undefined) => (s ? `${date(s, { weekday: 'short', month: 'short', day: 'numeric' })} · ${time(s)}` : '—')

export function ago(s: string | null | undefined) {
  if (!s) return '—'
  const m = Math.round((Date.now() - d(s).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const days = Math.round(h / 24)
  return days === 1 ? 'Yesterday' : days < 30 ? `${days} days ago` : shortDate(s)
}

export function until(s: string | null | undefined) {
  if (!s) return ''
  const m = Math.round((d(s).getTime() - Date.now()) / 60000)
  if (m < 0) return 'past due'
  if (m < 60) return `in ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `in ${h} hours`
  const days = Math.round(h / 24)
  return days === 1 ? 'tomorrow' : `in ${days} days`
}

export const waiting = (h: number) => (h < 24 ? `${h} h` : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'}`)

/** Datetime-local input value ↔ ISO */
export const toLocalInput = (iso: string) => {
  const x = new Date(iso)
  return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export const fromLocalInput = (v: string) => new Date(v).toISOString()

export const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}
export const today = () => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
export const firstName = (n: string | undefined) => (n ?? '').split(' ')[0]

export const FEE: Record<FeeStatus, { label: string; tone: Tone }> = {
  paid: { label: 'Paid', tone: 'ok' },
  partial: { label: 'Partial', tone: 'info' },
  due: { label: 'Due', tone: 'warn' },
  overdue: { label: 'Overdue', tone: 'bad' },
  none: { label: 'No fee', tone: 'neutral' },
}
export const ENROLL: Record<EnrollmentStatus, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'ok' },
  paused: { label: 'Paused', tone: 'neutral' },
  withdrawn: { label: 'Withdrawn', tone: 'bad' },
  completed: { label: 'Completed', tone: 'info' },
}
export const SUB: Record<SubStatus, { label: string; tone: Tone }> = {
  submitted: { label: 'In review', tone: 'info' },
  resubmitted: { label: 'Resubmitted', tone: 'info' },
  changes_requested: { label: 'Needs changes', tone: 'warn' },
  approved: { label: 'Approved', tone: 'ok' },
}
export const ATT: Record<AttStatus, string> = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' }
export const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', instructor: 'Instructor', mentor: 'Mentor', student: 'Student' }
export const ROLE_TONE: Record<string, Tone> = { owner: 'info', admin: 'info', instructor: 'ok', mentor: 'neutral', student: 'neutral' }

/** Week N of M from batch dates */
export function batchWeek(start: string | null, end: string | null) {
  if (!start) return null
  const s = d(start).getTime()
  const total = end ? Math.max(1, Math.round((d(end).getTime() - s) / (7 * 864e5))) : null
  const week = Math.max(0, Math.floor((Date.now() - s) / (7 * 864e5)) + 1)
  return { week: total ? Math.min(week, total) : week, total }
}

export const atRisk = (e: { attendanceRate: number | null; feeStatus: FeeStatus }) => (e.attendanceRate !== null && e.attendanceRate < 75) || e.feeStatus === 'overdue'
