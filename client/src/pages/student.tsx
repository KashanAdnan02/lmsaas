import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { AppShell } from '../components/AppShell'
import { Async, CopyButton, EmptyCard, EmptyRow, ErrorNote, Loading, Notice, useBatchPicker } from '../components/data'
import { Badge, Button, ButtonLink, Card, Check, Eyebrow, Field, H2, Input, KV, PageHeader, Progress, Stat, Table, Td, TextLink, Textarea, Th, cn, type Tone } from '../components/ui'
import { api } from '../lib/api'
import { date, dateTime, FEE, firstName, money, pct, shortDate, SUB, until } from '../lib/format'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'
import type { Assignment, AttStatus, Criterion, Enrollment, FeeStatus, List, Module, SubStatus } from '../lib/types'
import { duration, KIND } from './instructor'

/** Status badge for an assignment from the student's point of view. */
function myStatus(s: SubStatus | null | undefined, dueAt: string | null): { label: string; tone: Tone } {
  if (s) return SUB[s]
  if (dueAt && Date.parse(dueAt) < Date.now()) return { label: 'Missing', tone: 'bad' }
  return { label: 'Not submitted', tone: 'warn' }
}

type Grade = {
  assignmentId: string
  title: string
  dueAt: string | null
  passScore: number
  attempt: number | null
  status: SubStatus | null
  score: number | null
  feedback: string | null
  submittedAt: string | null
  reviewedAt: string | null
  reviewerName: string | null
}
type Progress = { enrollments: Enrollment[]; attendance: { sessionId: string; title: string; startsAt: string; batchName: string; status: AttStatus | null }[]; grades: Grade[] }

/* ============ Student dashboard ============ */

type StudentDash = {
  enrollments: Enrollment[]
  nextClass: { id: string; title: string; startsAt: string; durationMin: number; location: string | null; batchName: string } | null
  assignments: { id: string; title: string; dueAt: string | null; batchName: string; myStatus: SubStatus | null }[]
  announcements: { id: string; title: string; body: string; createdAt: string; authorName: string | null }[]
}

export function StudentDashboard() {
  const { user } = useSession()
  const dash = useApi<StudentDash>('~/me/dashboard')
  const progress = useApi<Progress>('~/me/progress')
  const latest = progress.data?.grades.filter((g) => g.reviewedAt).sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? ''))[0]

  return (
    <AppShell role="student">
      <Async {...dash}>
        {(d) => {
          const e = d.enrollments.find((x) => x.status === 'active') ?? d.enrollments[0]
          const due = d.assignments.filter((a) => a.myStatus !== 'approved').slice(0, 5)
          return (
            <>
              <PageHeader eyebrow={e ? `${e.programName} · ${e.batchName}` : 'Welcome'} title={`Welcome back, ${firstName(user?.name)}`} />
              {!e && <EmptyCard title="You’re not in a batch yet">Your academy will add you to a batch soon.</EmptyCard>}
              {e && e.feeBalance > 0 && (
                <div
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-[18px] py-3.5',
                    e.feeStatus === 'overdue' ? 'border-bad/30 bg-bad-soft' : 'border-warn-line bg-warn-soft',
                  )}
                >
                  <span className={cn('text-sm', e.feeStatus === 'overdue' ? 'text-bad' : 'text-warn-ink')}>
                    <strong>{money(e.feeBalance)}</strong> fee balance {e.feeDueDate ? `${e.feeStatus === 'overdue' ? 'was' : 'is'} due on ${date(e.feeDueDate, { month: 'short', day: 'numeric' })}` : 'outstanding'}.
                  </span>
                  <ButtonLink to="/student/fees" variant="primary" size="sm">
                    View fees
                  </ButtonLink>
                </div>
              )}
              {d.nextClass && (
                <Card className="flex flex-wrap items-center justify-between gap-6 p-6">
                  <div className="flex flex-[1_1_300px] flex-col gap-2">
                    <div className="flex items-center gap-2.5">
                      <Badge tone="info">{dateTime(d.nextClass.startsAt)}</Badge>
                      <span className="text-[13px] text-muted">{until(d.nextClass.startsAt)}</span>
                    </div>
                    <H2 size="lg">{d.nextClass.title}</H2>
                    <div className="text-sm text-muted">
                      {d.nextClass.batchName}
                      {d.nextClass.location && !d.nextClass.location.startsWith('http') && ` · ${d.nextClass.location}`}
                    </div>
                  </div>
                  {d.nextClass.location?.startsWith('http') && (
                    <a href={d.nextClass.location} target="_blank" rel="noreferrer" className="no-underline">
                      <Button size="lg" variant="primary">
                        Join class
                      </Button>
                    </a>
                  )}
                </Card>
              )}
              {e && (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
                  <Stat label="Attendance" value={pct(e.attendanceRate)}>
                    <Progress value={e.attendanceRate ?? 0} />
                  </Stat>
                  <Stat label="Assignments approved" value={`${e.assignmentsApproved} / ${e.assignmentsTotal}`} note={`${due.length} still to do`} />
                  <Stat label="Lessons done" value={`${e.lessonsDone} / ${e.lessonsTotal}`}>
                    <Progress value={e.lessonProgress ?? 0} />
                  </Stat>
                  <Stat
                    label="Certificate"
                    value={e.certificateCode ? 'Issued' : (e.attendanceRate ?? 100) >= 75 ? 'On track' : 'At risk'}
                    valueClass={cn('text-[22px]! py-[5px]', !e.certificateCode && (e.attendanceRate ?? 100) < 75 && 'text-bad')}
                  >
                    <TextLink to={e.certificateCode ? '/student/certificate' : '/student/progress'} className="text-[13px]">
                      {e.certificateCode ? 'View certificate' : 'See requirements'}
                    </TextLink>
                  </Stat>
                </div>
              )}
              <div className="flex flex-wrap items-start gap-6">
                <Card className="flex min-w-0 flex-[2_1_480px] flex-col gap-1 p-5">
                  <H2 className="mb-3">Due soon</H2>
                  {due.length === 0 && <p className="m-0 text-sm text-muted">You’re all caught up.</p>}
                  {due.map((a) => {
                    const st = myStatus(a.myStatus, a.dueAt)
                    return (
                      <Link
                        key={a.id}
                        to={`/student/assignments/${a.id}`}
                        className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft py-3.5 text-ink no-underline hover:text-ink"
                      >
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[15px] font-medium">{a.title}</span>
                          <span className="text-[13px] text-muted">{a.dueAt ? `Due ${dateTime(a.dueAt)}` : 'No deadline'}</span>
                        </div>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </Link>
                    )
                  })}
                </Card>
                <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
                  {latest && (
                    <Card className="flex flex-col gap-2.5 p-5">
                      <H2>Latest feedback</H2>
                      <div className="text-sm font-medium">
                        {latest.title} ·{' '}
                        <span className={latest.status === 'approved' ? 'text-ok' : 'text-warn'}>
                          {SUB[latest.status!].label}, {latest.score}
                        </span>
                      </div>
                      {latest.feedback && <p className="m-0 text-sm leading-[1.6] text-ink-2">“{latest.feedback}”</p>}
                      <div className="text-[13px] text-muted">
                        {latest.reviewerName} · {date(latest.reviewedAt, { month: 'short', day: 'numeric' })}
                      </div>
                    </Card>
                  )}
                  {d.announcements.slice(0, 2).map((a) => (
                    <Card key={a.id} className="flex flex-col gap-2.5 p-5">
                      <H2>Announcement</H2>
                      <div className="text-sm font-medium">{a.title}</div>
                      <p className="m-0 text-sm leading-[1.6] whitespace-pre-line text-ink-2">{a.body}</p>
                      <div className="text-[13px] text-muted">
                        {a.authorName} · {date(a.createdAt, { month: 'short', day: 'numeric' })}
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            </>
          )
        }}
      </Async>
    </AppShell>
  )
}

/* ============ Course outline (student) ============ */

export function StudentCourseOutline() {
  const { batch, picker, loading } = useBatchPicker()
  const mods = useApi<List<Module>>(batch ? `~/batches/${batch.id}/modules` : null)
  const asg = useApi<List<Assignment>>(batch ? `~/assignments?batchId=${batch.id}` : null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const act = useAction()

  const modules = mods.data?.data ?? []
  const lessons = modules.flatMap((m) => m.lessons)
  const done = lessons.filter((l) => l.completed).length
  const next = lessons.find((l) => !l.completed)

  const toggle = async (id: string, completed: boolean) => {
    if (await act.run(() => api(`~/lessons/${id}/complete`, { method: completed ? 'DELETE' : 'POST', body: completed ? undefined : {} }))) mods.reload()
  }

  return (
    <AppShell role="student">
      {loading && <Loading />}
      {batch && (
        <>
          <PageHeader eyebrow={`${batch.programName} · ${batch.name}`} title="Course outline" actions={picker} />
          <ErrorNote error={act.error ?? mods.error} />
          <Card className="flex flex-wrap items-center gap-6 px-6 py-5">
            <div className="flex flex-[1_1_320px] flex-col gap-2.5">
              <div className="flex justify-between text-sm">
                <span>
                  {modules.length} module{modules.length === 1 ? '' : 's'}
                </span>
                <span className="font-semibold">
                  {done} of {lessons.length} lessons done
                </span>
              </div>
              <Progress value={lessons.length ? Math.round((done / lessons.length) * 100) : 0} className="h-2" />
            </div>
            {next && (
              <Button
                variant="primary"
                onClick={() => {
                  setOpen({ ...open, [next.moduleId]: true })
                  document.getElementById(`lesson-${next.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }}
              >
                Continue: {next.title}
              </Button>
            )}
          </Card>
          {mods.data && modules.length === 0 && <EmptyCard title="Nothing published yet">Your instructor hasn’t published lessons for this batch yet.</EmptyCard>}
          <div className="flex flex-wrap items-start gap-6">
            <div className="flex min-w-0 flex-[3_1_540px] flex-col gap-3.5">
              {modules.map((m, i) => {
                const d = m.lessons.filter((l) => l.completed).length
                const all = m.lessons.length > 0 && d === m.lessons.length
                const started = d > 0
                const isOpen = open[m.id] ?? m.lessons.some((l) => l.id === next?.id)
                return (
                  <Card key={m.id} className="overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen({ ...open, [m.id]: !isOpen })}
                      className="flex w-full cursor-pointer items-center gap-3.5 border-0 bg-surface px-5 py-4 text-left text-ink hover:bg-subtle"
                    >
                      <span
                        className={cn(
                          'inline-flex size-8 flex-none items-center justify-center rounded-lg font-serif text-base font-semibold',
                          all ? 'bg-ok-soft text-ok' : started ? 'bg-brand text-white' : 'bg-chip text-muted',
                        )}
                      >
                        {i + 1}
                      </span>
                      <span className="flex flex-1 flex-col gap-0.5">
                        <span className="font-serif text-lg font-semibold">{m.title}</span>
                        <span className="text-[13px] text-muted">
                          {d} of {m.lessons.length} done
                        </span>
                      </span>
                      <Badge tone={all ? 'ok' : started ? 'info' : 'neutral'} className="hidden sm:inline-block">
                        {all ? 'Completed' : started ? 'In progress' : 'Upcoming'}
                      </Badge>
                      <span className="w-5 text-center text-xl text-muted">{isOpen ? '−' : '+'}</span>
                    </button>
                    {isOpen && (
                      <ol className="m-0 list-none border-t border-line-soft p-0">
                        {m.lessons.map((l) => {
                          const cur = l.id === next?.id
                          return (
                            <li
                              id={`lesson-${l.id}`}
                              key={l.id}
                              className={cn('flex min-h-[52px] items-center gap-3.5 border-b border-line-faint py-2.5 pr-5 pl-5 sm:pl-[66px]', cur ? 'bg-brand-tint' : 'bg-surface')}
                            >
                              <button
                                type="button"
                                aria-label={l.completed ? `Mark “${l.title}” not done` : `Mark “${l.title}” done`}
                                aria-pressed={l.completed}
                                onClick={() => toggle(l.id, l.completed)}
                                className={cn(
                                  'inline-flex size-[22px] flex-none cursor-pointer items-center justify-center rounded-full border p-0 text-white',
                                  l.completed ? 'border-ok bg-ok' : cur ? 'border-brand bg-surface' : 'border-field bg-surface hover:border-brand',
                                )}
                              >
                                {l.completed && <Check className="size-3" />}
                              </button>
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className={cn('text-sm', cur && 'font-semibold')}>{l.title}</span>
                                {cur && <span className="text-xs font-medium text-brand">Up next</span>}
                                {l.content && <span className="text-[13px] text-muted">{l.content}</span>}
                                {l.resourceUrl && (
                                  <a href={l.resourceUrl} target="_blank" rel="noreferrer" className="truncate text-[13px] no-underline">
                                    {l.resourceUrl.replace(/^https?:\/\//, '')}
                                  </a>
                                )}
                              </span>
                              <Badge tone={KIND[l.kind].tone}>{KIND[l.kind].label}</Badge>
                              <span className="w-14 text-right text-[13px] text-muted">{duration(l.durationMin)}</span>
                            </li>
                          )
                        })}
                      </ol>
                    )}
                  </Card>
                )
              })}
            </div>
            <aside className="flex min-w-0 flex-[2_1_300px] flex-col gap-6">
              {next && (
                <Card className="flex flex-col gap-3.5 p-6">
                  <Eyebrow>Up next</Eyebrow>
                  <H2>{next.title}</H2>
                  {next.content && <p className="m-0 text-sm leading-[1.6] text-ink-2">{next.content}</p>}
                  {next.resourceUrl && (
                    <a href={next.resourceUrl} target="_blank" rel="noreferrer" className="flex justify-between rounded-lg border border-line-soft px-3 py-2.5 text-sm text-ink no-underline hover:bg-subtle hover:text-ink">
                      <span className="truncate">{next.resourceUrl.replace(/^https?:\/\//, '')}</span>
                      <span className="text-muted">Link</span>
                    </a>
                  )}
                  <Button variant="primary" onClick={() => toggle(next.id, false)}>
                    Mark as done
                  </Button>
                </Card>
              )}
              <Card className="flex flex-col gap-2.5 p-6">
                <H2 size="sm">Assignments</H2>
                {asg.data?.data.length === 0 && <p className="m-0 text-sm text-muted">None yet.</p>}
                {asg.data?.data.map((a) => {
                  const st = myStatus(a.mySubmission?.status, a.dueAt)
                  return (
                    <Link key={a.id} to={`/student/assignments/${a.id}`} className="flex justify-between gap-2 border-t border-line-soft py-2.5 text-sm text-ink no-underline hover:text-ink">
                      <span>{a.title}</span>
                      <Badge tone={st.tone}>{a.mySubmission ? st.label : a.dueAt ? `Due ${shortDate(a.dueAt)}` : st.label}</Badge>
                    </Link>
                  )
                })}
              </Card>
            </aside>
          </div>
        </>
      )}
    </AppShell>
  )
}

/* ============ Assignments list ============ */

export function StudentAssignments() {
  const list = useApi<List<Assignment>>('~/assignments')
  return (
    <AppShell role="student">
      <PageHeader eyebrow="Your work" title="Assignments" />
      <ErrorNote error={list.error} />
      <Card className="overflow-hidden">
        <Table>
          <thead>
            <tr>
              <Th>Assignment</Th>
              <Th>Batch</Th>
              <Th>Due</Th>
              <Th>Attempt</Th>
              <Th>Score</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {!list.data && <EmptyRow cols={6}>Loading…</EmptyRow>}
            {list.data?.data.length === 0 && <EmptyRow cols={6}>No assignments yet.</EmptyRow>}
            {list.data?.data.map((a) => {
              const st = myStatus(a.mySubmission?.status, a.dueAt)
              return (
                <tr key={a.id}>
                  <Td>
                    <Link to={`/student/assignments/${a.id}`} className="font-medium no-underline">
                      {a.title}
                    </Link>
                  </Td>
                  <Td v="muted">{a.batchName}</Td>
                  <Td v="muted" nowrap>
                    {dateTime(a.dueAt)}
                  </Td>
                  <Td>{a.mySubmission ? `#${a.mySubmission.attempt}` : '—'}</Td>
                  <Td>{a.mySubmission?.score ?? '—'}</Td>
                  <Td>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      </Card>
    </AppShell>
  )
}

/* ============ Assignment & submit ============ */

type Attempt = { id: string; attempt: number; repoUrl: string | null; liveUrl: string | null; commitSha: string | null; note: string | null; status: SubStatus; submittedAt: string; score: number | null; feedback: string | null; reviewedAt: string | null }
type AsgDetail = Assignment & { rubric: Criterion[]; myAttempts: Attempt[] }

export function StudentAssignment() {
  const { assignmentId = '' } = useParams()
  const a = useApi<AsgDetail>(`~/assignments/${assignmentId}`)
  const act = useAction()
  const [f, setF] = useState({ repoUrl: '', liveUrl: '', commitSha: '', note: '' })
  const steps = ['Submit your repo and live link', 'Your mentor scores it on the rubric', 'Approved, or changes requested', 'Resubmit until approved']

  return (
    <AppShell role="student">
      <Async {...a}>
        {(d) => {
          const last = d.myAttempts[0]
          const waiting = last && (last.status === 'submitted' || last.status === 'resubmitted')
          const approved = last?.status === 'approved'
          const outOfAttempts = !!d.maxAttempts && (last?.attempt ?? 0) >= d.maxAttempts
          const canSubmit = d.status === 'published' && !waiting && !approved && !outOfAttempts
          const step = !last ? 0 : waiting ? 1 : approved ? 2 : 3
          const dueTone: Tone = !d.dueAt ? 'neutral' : Date.parse(d.dueAt) < Date.now() ? 'bad' : Date.parse(d.dueAt) - Date.now() < 2 * 864e5 ? 'warn' : 'info'
          return (
            <>
              <PageHeader
                breadcrumb={[{ label: 'Assignments', to: '/student/assignments' }, { label: d.title }]}
                title={d.title}
                meta={
                  <>
                    {d.dueAt && <Badge tone={dueTone}>{Date.parse(d.dueAt) < Date.now() ? 'Past due' : `Due ${until(d.dueAt)}`}</Badge>}
                    {d.dueAt && <span>{dateTime(d.dueAt)}</span>}
                    <span>Pass mark {d.passScore} / 100</span>
                    {d.maxAttempts && <span>{d.maxAttempts} attempts allowed</span>}
                  </>
                }
              />
              <div className="flex flex-wrap items-start gap-6">
                <div className="flex min-w-0 flex-[3_1_480px] flex-col gap-6">
                  <Card className="flex flex-col gap-3.5 p-6">
                    <H2>Brief</H2>
                    <p className="m-0 text-[15px] leading-[1.65] whitespace-pre-line text-ink-2">{d.brief || 'No brief provided.'}</p>
                  </Card>
                  <Card className="overflow-hidden">
                    <div className="px-6 pt-5 pb-3">
                      <H2>Rubric</H2>
                    </div>
                    <Table minWidth={480}>
                      <thead>
                        <tr>
                          <Th>Criterion</Th>
                          <Th>What good looks like</Th>
                          <Th>Weight</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.rubric.map((c) => (
                          <tr key={c.id}>
                            <Td v="strong">{c.name}</Td>
                            <Td v="muted">{c.description ?? '—'}</Td>
                            <Td>{c.weight}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </Card>
                  {d.myAttempts.map((t) => (
                    <Card key={t.id} className="flex flex-col gap-2.5 p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <H2 size="sm">Attempt {t.attempt}</H2>
                        <Badge tone={SUB[t.status].tone}>
                          {SUB[t.status].label}
                          {t.score !== null && ` · ${t.score}`}
                        </Badge>
                      </div>
                      <div className="text-[13px] text-muted">
                        Submitted {dateTime(t.submittedAt)}
                        {t.repoUrl && (
                          <>
                            {' · '}
                            <a href={t.repoUrl} target="_blank" rel="noreferrer" className="no-underline">
                              repo
                            </a>
                          </>
                        )}
                        {t.liveUrl && (
                          <>
                            {' · '}
                            <a href={t.liveUrl} target="_blank" rel="noreferrer" className="no-underline">
                              live
                            </a>
                          </>
                        )}
                      </div>
                      {t.feedback && <p className="m-0 text-sm leading-[1.6] whitespace-pre-line text-ink-2">“{t.feedback}”</p>}
                    </Card>
                  ))}
                </div>
                <aside className="flex min-w-0 flex-[2_1_340px] flex-col gap-6">
                  <Card as="form" className="flex flex-col gap-[18px] p-6">
                    <H2>{last ? (approved ? 'Approved 🎉' : waiting ? 'Waiting for review' : 'Resubmit') : 'Your submission'}</H2>
                    <ErrorNote error={act.error} />
                    {approved && <Notice tone="ok">Your mentor approved this assignment with a score of {last.score}.</Notice>}
                    {waiting && <Notice>Your attempt {last.attempt} is in the review queue. You’ll be able to resubmit if changes are requested.</Notice>}
                    {d.status === 'closed' && !approved && <Notice tone="warn">Submissions are closed for this assignment.</Notice>}
                    {outOfAttempts && !approved && <Notice tone="warn">You’ve used all {d.maxAttempts} attempts.</Notice>}
                    {canSubmit && (
                      <>
                        <Field label="GitHub repository">
                          <Input type="url" placeholder="https://github.com/you/project" value={f.repoUrl} onChange={(e) => setF({ ...f, repoUrl: e.target.value })} />
                        </Field>
                        <Field label="Live URL" optional>
                          <Input type="url" placeholder="https://your-app.vercel.app" value={f.liveUrl} onChange={(e) => setF({ ...f, liveUrl: e.target.value })} />
                        </Field>
                        <Field label="Commit hash" optional hint="The exact commit you want reviewed.">
                          <Input placeholder="a3f9c21" value={f.commitSha} onChange={(e) => setF({ ...f, commitSha: e.target.value.trim() })} className="font-mono" />
                        </Field>
                        <Field label="Note for your mentor" optional>
                          <Textarea rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
                        </Field>
                        <Button
                          type="submit"
                          variant="primary"
                          size="lg"
                          disabled={act.busy || (!f.repoUrl && !f.liveUrl)}
                          onClick={async (e) => {
                            e.preventDefault()
                            const r = await act.run(() =>
                              api(`~/assignments/${d.id}/submissions`, {
                                body: { repoUrl: f.repoUrl || undefined, liveUrl: f.liveUrl || null, commitSha: f.commitSha || undefined, note: f.note || null },
                              }),
                            )
                            if (r) {
                              setF({ repoUrl: '', liveUrl: '', commitSha: '', note: '' })
                              a.reload()
                            }
                          }}
                        >
                          {act.busy ? 'Submitting…' : last ? 'Resubmit for review' : 'Submit for review'}
                        </Button>
                      </>
                    )}
                  </Card>
                  <Card className="flex flex-col gap-3.5 p-6">
                    <H2 size="sm">How review works</H2>
                    <ol className="m-0 flex list-none flex-col gap-3 p-0 text-sm">
                      {steps.map((s, i) => (
                        <li key={s} className="flex items-center gap-3">
                          <span
                            className={cn(
                              'inline-flex size-6 flex-none items-center justify-center rounded-full text-xs',
                              i === step ? 'bg-brand font-semibold text-white' : i < step ? 'bg-ok-soft text-ok' : 'border border-field',
                            )}
                          >
                            {i < step ? '✓' : i + 1}
                          </span>
                          {s}
                        </li>
                      ))}
                    </ol>
                  </Card>
                </aside>
              </div>
            </>
          )
        }}
      </Async>
    </AppShell>
  )
}

/* ============ My progress ============ */

type Day = 'P' | 'L' | 'A' | 'E' | 'U'
const DAY_CLASS: Record<Day, string> = {
  P: 'bg-brand',
  L: 'bg-late',
  A: 'bg-surface shadow-[inset_0_0_0_1px_var(--color-bad)]',
  E: 'bg-chip',
  U: 'bg-line',
}
const DAY_LABEL: Record<Day, string> = { P: 'Present', L: 'Late', A: 'Absent', E: 'Excused', U: 'Not marked' }
const toDay = (s: AttStatus | null): Day => (s === 'present' ? 'P' : s === 'late' ? 'L' : s === 'absent' ? 'A' : s === 'excused' ? 'E' : 'U')

export function MyProgress() {
  const p = useApi<Progress>('~/me/progress')
  return (
    <AppShell role="student">
      <Async {...p}>
        {(d) => {
          const e = d.enrollments.find((x) => x.status === 'active') ?? d.enrollments[0]
          // group classes into weeks from the first class
          const weeks: { status: AttStatus | null; title: string; startsAt: string }[][] = []
          const t0 = d.attendance[0] ? Date.parse(d.attendance[0].startsAt) : 0
          d.attendance.forEach((a) => {
            const w = Math.floor((Date.parse(a.startsAt) - t0) / (7 * 864e5))
            ;(weeks[w] ??= []).push(a)
          })
          const graded = d.grades.length
          const approved = d.grades.filter((g) => g.status === 'approved').length
          const rules = [
            { rule: 'Attendance at least 75%', now: `You: ${pct(e?.attendanceRate)}`, met: (e?.attendanceRate ?? 0) >= 75 },
            { rule: 'All graded assignments approved', now: `${approved} of ${graded} approved`, met: graded > 0 && approved === graded },
          ]
          return (
            <>
              <PageHeader eyebrow={e ? `${e.programName} · ${e.batchName}` : ''} title="My progress" />
              <div className="flex flex-wrap items-start gap-6">
                <Card className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 p-6">
                  <H2>Certificate requirements</H2>
                  {rules.map((r) => (
                    <div key={r.rule} className="flex items-start gap-3">
                      <span className={cn('inline-flex size-6 flex-none items-center justify-center rounded-full', r.met ? 'bg-ok-soft text-ok' : 'bg-chip text-faint')}>
                        <Check className="size-3.5" />
                      </span>
                      <div className="flex flex-col gap-0.5 text-sm">
                        <span className="font-medium">{r.rule}</span>
                        <span className="text-muted">{r.now}</span>
                      </div>
                    </div>
                  ))}
                  {e?.certificateCode && (
                    <Notice tone="ok">
                      Certificate issued! <Link to="/student/certificate">View it →</Link>
                    </Notice>
                  )}
                </Card>
                <Card className="flex min-w-0 flex-[2_1_480px] flex-col gap-4 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <H2>Attendance by week</H2>
                    <span className="text-sm text-muted">
                      {e?.sessionsAttended ?? 0} of {e?.sessionsMarked ?? 0} classes · {pct(e?.attendanceRate)}
                    </span>
                  </div>
                  {d.attendance.length === 0 && <p className="m-0 text-sm text-muted">No classes held yet.</p>}
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                    {weeks.map((days, i) => (
                      <div key={i} className="flex flex-col gap-1.5">
                        <div className="text-xs text-muted">Week {i + 1}</div>
                        <div className="flex gap-1">
                          {(days ?? []).map((a, j) => (
                            <span key={j} title={`${a.title} · ${date(a.startsAt, { month: 'short', day: 'numeric' })} · ${DAY_LABEL[toDay(a.status)]}`} className={cn('h-7 flex-1 rounded', DAY_CLASS[toDay(a.status)])} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-4 text-[13px] text-muted">
                    {(Object.keys(DAY_LABEL) as Day[]).map((k) => (
                      <span key={k} className="flex items-center gap-1.5">
                        <span className={cn('size-3 rounded-[3px]', DAY_CLASS[k])} />
                        {DAY_LABEL[k]}
                      </span>
                    ))}
                  </div>
                </Card>
              </div>
              <Card className="overflow-hidden">
                <div className="px-6 pt-5 pb-3">
                  <H2>Assignments</H2>
                </div>
                <Table>
                  <thead>
                    <tr>
                      <Th>Assignment</Th>
                      <Th>Submitted</Th>
                      <Th>Attempts</Th>
                      <Th>Score</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.grades.length === 0 && <EmptyRow cols={5}>No assignments yet.</EmptyRow>}
                    {d.grades.map((g) => {
                      const st = myStatus(g.status, g.dueAt)
                      return (
                        <tr key={g.assignmentId}>
                          <Td>
                            <Link to={`/student/assignments/${g.assignmentId}`} className="font-medium no-underline">
                              {g.title}
                            </Link>
                          </Td>
                          <Td v="muted">{shortDate(g.submittedAt)}</Td>
                          <Td>{g.attempt ?? 0}</Td>
                          <Td>{g.score ?? '—'}</Td>
                          <Td>
                            <Badge tone={st.tone}>{st.label}</Badge>
                          </Td>
                        </tr>
                      )
                    })}
                  </tbody>
                </Table>
              </Card>
            </>
          )
        }}
      </Async>
    </AppShell>
  )
}

/* ============ Fees (student) ============ */

type MyFees = {
  data: { enrollmentId: string; batchName: string; programName: string; feeTotal: number; feePaid: number; feeBalance: number; feeDueDate: string | null; feeStatus: FeeStatus }[]
  payments: { id: string; amount: number; method: string; reference: string | null; paidAt: string; batchName: string }[]
}
const METHOD_LABEL: Record<string, string> = { cash: 'Cash', bank_transfer: 'Bank transfer', card: 'Card', wallet: 'Mobile wallet', other: 'Other' }

export function StudentFees() {
  const { current } = useSession()
  const fees = useApi<MyFees>('~/me/fees')
  return (
    <AppShell role="student">
      <PageHeader eyebrow="Your account" title="Fees & payments" />
      <Async {...fees}>
        {(d) => {
          const total = d.data.reduce((s, x) => s + x.feeTotal, 0)
          const paid = d.data.reduce((s, x) => s + x.feePaid, 0)
          const balance = d.data.reduce((s, x) => s + x.feeBalance, 0)
          const nextDue = d.data.filter((x) => x.feeBalance > 0 && x.feeDueDate).sort((a, b) => a.feeDueDate!.localeCompare(b.feeDueDate!))[0]
          return (
            <div className="flex flex-wrap items-start gap-6">
              <div className="flex min-w-0 flex-[3_1_520px] flex-col gap-6">
                <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
                  <Stat size="md" label="Amount due" value={money(balance)} valueClass={nextDue?.feeStatus === 'overdue' ? 'text-bad' : undefined} note={balance ? (nextDue ? `Due ${date(nextDue.feeDueDate)}` : 'Outstanding') : 'You are all paid up'} />
                  <Stat size="md" label="Paid so far" value={money(paid)} note={`of ${money(total)} total`} />
                  <Stat size="md" label="Payments" value={d.payments.length} note={d.payments[0] ? `Last on ${date(d.payments[0].paidAt)}` : 'None yet'} />
                </div>
                <Card className="overflow-hidden">
                  <div className="px-6 pt-5 pb-3">
                    <H2>Your fees</H2>
                  </div>
                  <Table minWidth={520}>
                    <thead>
                      <tr>
                        <Th>Course</Th>
                        <Th>Total</Th>
                        <Th>Paid</Th>
                        <Th>Balance</Th>
                        <Th>Due</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.data.length === 0 && <EmptyRow cols={6}>No fees.</EmptyRow>}
                      {d.data.map((x) => (
                        <tr key={x.enrollmentId}>
                          <Td v="strong">
                            {x.programName} · {x.batchName}
                          </Td>
                          <Td>{money(x.feeTotal)}</Td>
                          <Td>{money(x.feePaid)}</Td>
                          <Td v="strong">{money(x.feeBalance)}</Td>
                          <Td v="muted">{shortDate(x.feeDueDate)}</Td>
                          <Td>
                            <Badge tone={FEE[x.feeStatus].tone}>{FEE[x.feeStatus].label}</Badge>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </Card>
                <Card className="overflow-hidden">
                  <div className="px-6 pt-5 pb-3">
                    <H2>Payment history</H2>
                  </div>
                  <Table minWidth={480}>
                    <thead>
                      <tr>
                        <Th>Date</Th>
                        <Th>Amount</Th>
                        <Th>Method</Th>
                        <Th>Reference</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.payments.length === 0 && <EmptyRow cols={4}>No payments yet.</EmptyRow>}
                      {d.payments.map((p) => (
                        <tr key={p.id}>
                          <Td>{date(p.paidAt)}</Td>
                          <Td v="strong">{money(p.amount)}</Td>
                          <Td v="muted">{METHOD_LABEL[p.method] ?? p.method}</Td>
                          <Td v="mono">{p.reference ?? '—'}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </Card>
              </div>
              <Card className="flex min-w-0 flex-[2_1_360px] flex-col gap-5 p-6">
                {balance > 0 ? (
                  <>
                    <div>
                      <H2>How to pay</H2>
                      <p className="m-0 mt-1 text-sm text-muted">Pay {current?.tenant.name} directly by cash, bank transfer or mobile wallet.</p>
                    </div>
                    <div className="flex items-baseline justify-between rounded-lg border border-line-soft bg-subtle px-4 py-3.5">
                      <span className="text-sm">Balance</span>
                      <span className="font-serif text-[26px] leading-[1.1] font-semibold">{money(balance)}</span>
                    </div>
                    {nextDue && (
                      <dl className="m-0 flex flex-col gap-2 rounded-lg border border-line-soft bg-subtle px-4 py-3.5 text-sm">
                        <KV k="Reference" mono>
                          {nextDue.enrollmentId.slice(0, 8).toUpperCase()}
                        </KV>
                        <KV k="Course">{nextDue.batchName}</KV>
                      </dl>
                    )}
                    <p className="m-0 text-[13px] leading-normal text-muted">
                      Quote the reference with your payment. It shows up here as soon as your academy records it.
                      <span className="ml-1 inline-block">
                        <CopyButton text={nextDue?.enrollmentId.slice(0, 8).toUpperCase() ?? ''} label="Copy reference" />
                      </span>
                    </p>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-4 py-3 text-center">
                    <span className="inline-flex size-14 items-center justify-center rounded-full bg-ok-soft text-ok">
                      <Check className="size-7" />
                    </span>
                    <H2>You’re all paid up</H2>
                    <p className="m-0 text-sm leading-[1.6] text-muted">Thank you! There’s nothing to pay right now.</p>
                  </div>
                )}
              </Card>
            </div>
          )
        }}
      </Async>
    </AppShell>
  )
}

/* ============ Certificate ============ */

type MyCerts = {
  data: { id: string; code: string; issuedAt: string; revokedAt: string | null; studentName: string; batchName: string; programName: string; durationWeeks: number | null }[]
  branding: { academyName: string; logoUrl: string | null; brandColor: string | null; poweredBy: string | null }
}

export function StudentCertificate() {
  const { user } = useSession()
  const certs = useApi<MyCerts>('~/certificates')
  const prog = useApi<Progress>('~/me/progress')
  const verifyUrl = (code: string) => `${window.location.origin}/verify/${code}`

  return (
    <AppShell role="student">
      <Async {...certs}>
        {(d) => {
          const c = d.data.find((x) => !x.revokedAt)
          const e = prog.data?.enrollments[0]
          const name = c?.studentName ?? user?.name ?? ''
          const color = d.branding.brandColor ?? undefined
          return (
            <>
              <PageHeader
                eyebrow={c ? `Issued ${date(c.issuedAt)}` : 'Preview · issued when requirements are met'}
                title="Your certificate"
                actions={
                  c && (
                    <>
                      <a
                        className="no-underline"
                        target="_blank"
                        rel="noreferrer"
                        href={`https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(c.programName)}&organizationName=${encodeURIComponent(d.branding.academyName)}&certId=${c.code}&certUrl=${encodeURIComponent(verifyUrl(c.code))}`}
                      >
                        <Button>Add to LinkedIn</Button>
                      </a>
                      <CopyButton text={verifyUrl(c.code)} label="Copy verify link" />
                      <Button variant="primary" onClick={() => window.print()}>
                        Print / save PDF
                      </Button>
                    </>
                  )
                }
              />
              {!c && <Notice>Your certificate is issued once you meet the requirements on <Link to="/student/progress">My progress</Link>. This is a preview.</Notice>}
              <div className={cn('rounded-[10px] border border-line bg-paper-bg p-3 sm:p-6', !c && 'opacity-60')}>
                <div className="mx-auto box-border max-w-[880px] border border-field bg-paper p-2.5 shadow-[0_2px_10px_rgba(26,26,24,0.06)] sm:aspect-[1.414] sm:p-5">
                  <div
                    className="box-border flex h-full flex-col items-center justify-between gap-8 border border-brand px-5 py-10 text-center outline-4 -outline-offset-[10px] outline-brand outline-double sm:px-14 sm:py-12"
                    style={color ? { borderColor: color, outlineColor: color } : undefined}
                  >
                    <div className="flex flex-col items-center gap-2.5">
                      {d.branding.logoUrl ? (
                        <img src={d.branding.logoUrl} alt="" className="h-12 object-contain" />
                      ) : (
                        <span className="inline-flex size-12 items-center justify-center rounded-full border border-brand font-serif text-[22px] font-semibold text-brand" style={color ? { color, borderColor: color } : undefined}>
                          {d.branding.academyName[0]}
                        </span>
                      )}
                      <div className="text-[13px] tracking-[0.25em] text-brand uppercase" style={color ? { color } : undefined}>
                        {d.branding.academyName}
                      </div>
                    </div>
                    <div className="flex flex-col items-center gap-3.5">
                      <div className="font-serif text-[28px] font-medium text-ink sm:text-[40px]">Certificate of Completion</div>
                      <div className="text-[15px] text-muted">This certifies that</div>
                      <div className="border-b border-field px-8 pb-2 font-serif text-[34px] text-brand italic sm:text-[46px]" style={color ? { color } : undefined}>
                        {name}
                      </div>
                      <div className="max-w-[520px] text-[15px] leading-[1.6] text-ink-2">
                        has completed the {c?.durationWeeks ? `${c.durationWeeks}-week ` : ''}
                        {c?.programName ?? e?.programName ?? 'program'}, {c?.batchName ?? e?.batchName}.
                      </div>
                    </div>
                    <div className="flex w-full flex-col items-center justify-between gap-2 text-[13px] text-muted sm:flex-row sm:items-end">
                      <span>Issued {c ? date(c.issuedAt, { month: 'long', day: 'numeric', year: 'numeric' }) : '—'}</span>
                      <span className="font-mono">Verify: {c?.code ?? 'CD-XXXX-XXXX'}</span>
                      {d.branding.poweredBy && <span>Powered by {d.branding.poweredBy}</span>}
                    </div>
                  </div>
                </div>
              </div>
              {c && (
                <p className="m-0 text-sm text-muted">
                  Anyone can confirm this certificate at <TextLink to={`/verify/${c.code}`}>{verifyUrl(c.code)}</TextLink>.
                </p>
              )}
            </>
          )
        }}
      </Async>
    </AppShell>
  )
}
