import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AppShell } from '../components/AppShell'
import { Async, EmptyCard, EmptyRow, ErrorNote, Loading, Notice, Panel, useBatchPicker } from '../components/data'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardToolbar,
  Checkbox,
  Eyebrow,
  Field,
  H2,
  Input,
  PageHeader,
  Progress,
  Select,
  Stat,
  Table,
  Td,
  TextButton,
  TextLink,
  Textarea,
  Th,
  cn,
  type Tone,
} from '../components/ui'
import { api } from '../lib/api'
import { ATT, atRisk, date, dateTime, firstName, fromLocalInput, greeting, pct, shortDate, SUB, time, today, toLocalInput, until } from '../lib/format'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'
import type { Announcement, Assignment, AttStatus, Enrollment, Lesson, List, Module, Session, Submission } from '../lib/types'

export const KIND: Record<Lesson['kind'], { label: string; tone: Tone }> = {
  lesson: { label: 'Live class', tone: 'info' },
  video: { label: 'Video', tone: 'neutral' },
  reading: { label: 'Reading', tone: 'neutral' },
  lab: { label: 'Lab', tone: 'warn' },
  quiz: { label: 'Quiz', tone: 'ok' },
}
export const duration = (m: number | null) => (!m ? '' : m >= 60 ? `${+(m / 60).toFixed(1)} h` : `${m} min`)

const ASG_STATUS: Record<Assignment['status'], { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'warn' },
  published: { label: 'Open', tone: 'ok' },
  closed: { label: 'Closed', tone: 'neutral' },
}

/* ============ Instructor dashboard ============ */

type Teaching = {
  batches: { id: string; name: string; status: string; students: number }[]
  upcomingClasses: { id: string; title: string; startsAt: string; durationMin: number; location: string | null; batchName: string; marked: number }[]
  assignments: { id: string; title: string; dueAt: string | null; batchName: string; pendingReview: number }[]
}

export function InstructorDashboard() {
  const { user } = useSession()
  const teaching = useApi<Teaching>('~/me/teaching')
  const { batch, picker } = useBatchPicker()
  const roster = useApi<List<Enrollment>>(batch ? `~/batches/${batch.id}/roster` : null)
  const asg = useApi<List<Assignment>>(batch ? `~/assignments?batchId=${batch.id}` : null)
  const next = teaching.data?.upcomingClasses.find((c) => Date.parse(c.startsAt) + c.durationMin * 60000 > Date.now())
  const nudge = (roster.data?.data ?? []).filter((e) => e.status === 'active' && (atRisk(e) || e.assignmentsTotal - e.assignmentsApproved >= 2)).slice(0, 6)

  return (
    <AppShell role="instructor">
      <PageHeader
        eyebrow={today()}
        title={`${greeting()}, ${firstName(user?.name)}`}
        actions={
          <>
            {picker}
            <ButtonLink to="/instructor/announcements">Post announcement</ButtonLink>
            <ButtonLink to="/instructor/assignments/new" variant="primary">
              New assignment
            </ButtonLink>
          </>
        }
      />
      <ErrorNote error={teaching.error} />
      {teaching.data && teaching.data.batches.length === 0 && (
        <EmptyCard title="You’re not assigned to a batch yet">Ask your academy owner to add you to a batch as its instructor.</EmptyCard>
      )}
      {next ? (
        <Card className="flex flex-wrap items-center justify-between gap-6 p-6">
          <div className="flex flex-[1_1_320px] flex-col gap-2">
            <div className="flex items-center gap-2.5">
              <Badge tone="info">{dateTime(next.startsAt)}</Badge>
              <span className="text-[13px] text-muted">{until(next.startsAt) === 'past due' ? 'happening now' : until(next.startsAt)}</span>
            </div>
            <H2 size="lg">{next.title}</H2>
            <div className="text-sm text-muted">
              {next.batchName}
              {next.location && ` · ${next.location}`}
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {next.location?.startsWith('http') && (
              <a href={next.location} target="_blank" rel="noreferrer" className="no-underline">
                <Button>Open class link</Button>
              </a>
            )}
            <ButtonLink to={`/instructor/attendance?session=${next.id}`} variant="primary">
              Take attendance
            </ButtonLink>
          </div>
        </Card>
      ) : (
        teaching.data &&
        teaching.data.batches.length > 0 && (
          <Notice>
            No classes in the next 7 days. <Link to="/instructor/attendance">Schedule one →</Link>
          </Notice>
        )
      )}
      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[2_1_520px] overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-5 pb-3">
            <H2>Assignments</H2>
            <TextLink to="/instructor/assignments">All</TextLink>
          </div>
          <Table minWidth={520}>
            <thead>
              <tr>
                <Th>Assignment</Th>
                <Th>Due</Th>
                <Th>Submitted</Th>
                <Th>Approved</Th>
              </tr>
            </thead>
            <tbody>
              {asg.data?.data.length === 0 && <EmptyRow cols={4}>No assignments yet.</EmptyRow>}
              {asg.data?.data.map((a) => (
                <tr key={a.id}>
                  <Td v="strong">
                    {a.title} {a.status !== 'published' && <Badge tone={ASG_STATUS[a.status].tone}>{ASG_STATUS[a.status].label}</Badge>}
                  </Td>
                  <Td v="muted" nowrap>
                    {shortDate(a.dueAt)}
                  </Td>
                  <Td className="min-w-[140px]">
                    <div className="mb-1.5 text-[13px]">
                      {a.submittedCount} / {a.studentCount}
                    </div>
                    <Progress value={a.studentCount ? Math.round(((a.submittedCount ?? 0) / a.studentCount) * 100) : 0} />
                  </Td>
                  <Td>{a.approvedCount}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card className="flex min-w-0 flex-[1_1_300px] flex-col gap-1 p-5">
          <H2 className="mb-3">This week</H2>
          {teaching.data?.upcomingClasses.length === 0 && <p className="m-0 text-sm text-muted">Nothing scheduled.</p>}
          {teaching.data?.upcomingClasses.map((s) => {
            const d = new Date(s.startsAt)
            return (
              <Link key={s.id} to={`/instructor/attendance?session=${s.id}`} className="flex gap-3.5 border-t border-line-soft py-3 text-ink no-underline hover:text-ink">
                <div className="w-11 flex-none text-center">
                  <Eyebrow>{d.toLocaleDateString('en-US', { weekday: 'short' })}</Eyebrow>
                  <div className="font-serif text-[22px] font-semibold">{d.getDate()}</div>
                </div>
                <div className="flex flex-col gap-0.5 text-sm">
                  <span className="font-medium">{s.title}</span>
                  <span className="text-[13px] text-muted">
                    {time(s.startsAt)} · {s.batchName}
                    {s.marked > 0 && ` · ${s.marked} marked`}
                  </span>
                </div>
              </Link>
            )
          })}
        </Card>
      </div>
      <Card className="flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <H2>Needs a nudge</H2>
          <span className="text-[13px] text-muted">Under 75% attendance, fees overdue, or 2+ assignments not yet approved</span>
        </div>
        {roster.data && nudge.length === 0 && <p className="m-0 text-sm text-muted">Everyone’s on track.</p>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
          {nudge.map((n) => (
            <div key={n.enrollmentId} className="flex items-center justify-between gap-3 rounded-lg border border-line-soft p-3.5">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{n.studentName}</span>
                <span className="text-[13px] text-muted">
                  {pct(n.attendanceRate)} attendance · {n.assignmentsTotal - n.assignmentsApproved} not approved
                </span>
              </div>
              <a href={`mailto:${n.studentEmail}`} className="no-underline">
                <Button size="sm">Email</Button>
              </a>
            </div>
          ))}
        </div>
      </Card>
    </AppShell>
  )
}

/* ============ Class & attendance ============ */

const ATT_OPTS: { id: AttStatus; on: string }[] = [
  { id: 'present', on: 'bg-ok-soft text-ok' },
  { id: 'late', on: 'bg-warn-soft text-warn' },
  { id: 'absent', on: 'bg-bad-soft text-bad' },
  { id: 'excused', on: 'bg-chip text-ink' },
]

type RollRow = { studentId: string; name: string; email: string; status: AttStatus | null; markedAt: string | null }

export function ClassAttendance() {
  const [params, setParams] = useSearchParams()
  const { batch, picker, loading } = useBatchPicker()
  const sessions = useApi<List<Session>>(batch ? `~/batches/${batch.id}/sessions` : null)
  const [showNew, setShowNew] = useState(false)

  const list = sessions.data?.data ?? []
  // Default: the class happening now / most recent one, else the next one.
  const defaultId = useMemo(() => {
    const started = list.filter((s) => Date.parse(s.startsAt) <= Date.now() + 30 * 60000)
    return (started[started.length - 1] ?? list[0])?.id
  }, [list])
  const sessionId = params.get('session') && list.some((s) => s.id === params.get('session')) ? params.get('session')! : defaultId

  return (
    <AppShell role="instructor">
      {loading && <Loading />}
      {!loading && !batch && <EmptyCard title="No batch yet">You need to be assigned to a batch before you can take attendance.</EmptyCard>}
      {batch && (
        <>
          <PageHeader
            breadcrumb={[{ label: 'Dashboard', to: '/instructor' }, { label: `${batch.programName} · ${batch.name}` }]}
            title="Class & attendance"
            actions={
              <>
                {picker}
                <Button variant={list.length ? 'secondary' : 'primary'} onClick={() => setShowNew(true)}>
                  Schedule class
                </Button>
              </>
            }
          />
          {showNew && (
            <NewSessionPanel
              batchId={batch.id}
              onClose={() => setShowNew(false)}
              onCreated={(id) => {
                setShowNew(false)
                sessions.reload()
                setParams({ session: id })
              }}
            />
          )}
          {sessions.data && list.length === 0 && !showNew && <EmptyCard title="No classes scheduled">Schedule your first class to start taking attendance.</EmptyCard>}
          {list.length > 0 && (
            <label className="max-w-[520px]">
              <span className="sr-only">Class</span>
              <Select value={sessionId} onChange={(e) => setParams({ session: e.target.value })}>
                {list.map((s) => (
                  <option key={s.id} value={s.id}>
                    {dateTime(s.startsAt)} — {s.title} {s.marked ? `(${s.marked} marked)` : ''}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {sessionId && <AttendanceSheet key={sessionId} sessionId={sessionId} batchId={batch.id} onSaved={sessions.reload} />}
        </>
      )}
    </AppShell>
  )
}

function NewSessionPanel({ batchId, onClose, onCreated }: { batchId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const act = useAction()
  const start = new Date()
  start.setHours(19, 0, 0, 0)
  return (
    <Panel title="Schedule a class" onClose={onClose}>
      <ErrorNote error={act.error} />
      <form
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          const r = await act.run(() =>
            api<List<Session>>(`~/batches/${batchId}/sessions`, {
              body: {
                title: f.get('title'),
                startsAt: fromLocalInput(String(f.get('startsAt'))),
                durationMin: Number(f.get('duration')),
                location: f.get('location') || null,
                repeatWeeks: Number(f.get('repeat')) || undefined,
              },
            }),
          )
          if (r) onCreated(r.data[0].id)
        }}
      >
        <Field label="Title" className="sm:col-span-2">
          <Input name="title" placeholder="e.g. Session 18 · React state and effects" required />
        </Field>
        <Field label="Starts">
          <Input name="startsAt" type="datetime-local" defaultValue={toLocalInput(start.toISOString())} required />
        </Field>
        <Field label="Duration (minutes)">
          <Input name="duration" type="number" min={15} defaultValue={120} />
        </Field>
        <Field label="Where" optional hint="A room or a Meet/Zoom link">
          <Input name="location" placeholder="https://meet.google.com/…" />
        </Field>
        <Field label="Repeat weekly for" hint="Creates one class per week">
          <Select name="repeat" defaultValue="1">
            {[1, 2, 4, 8, 12, 16, 24].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? 'Just once' : `${n} weeks`}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="primary" className="self-start" disabled={act.busy}>
          Schedule
        </Button>
      </form>
    </Panel>
  )
}

function AttendanceSheet({ sessionId, batchId, onSaved }: { sessionId: string; batchId: string; onSaved: () => void }) {
  const sheet = useApi<{ session: Session; data: RollRow[] }>(`~/sessions/${sessionId}/attendance`)
  const roster = useApi<List<Enrollment>>(`~/batches/${batchId}/roster`)
  const [st, setSt] = useState<Record<string, AttStatus>>({})
  const [saved, setSaved] = useState(false)
  const act = useAction()

  useEffect(() => {
    if (sheet.data) setSt(Object.fromEntries(sheet.data.data.map((r) => [r.studentId, r.status ?? 'present'])))
  }, [sheet.data])

  const rows = sheet.data?.data ?? []
  const counts = Object.values(st).reduce((c, v) => ({ ...c, [v]: c[v] + 1 }), { present: 0, late: 0, absent: 0, excused: 0 } as Record<AttStatus, number>)
  const overall = (id: string) => roster.data?.data.find((e) => e.studentId === id)?.attendanceRate ?? null
  const s = sheet.data?.session

  return (
    <Async {...sheet}>
      {() => (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <H2 size="lg">{s!.title}</H2>
              <div className="flex flex-wrap gap-3 text-sm text-muted">
                <span>{dateTime(s!.startsAt)}</span>
                {s!.location && <span>{s!.location}</span>}
                {s!.marked > 0 ? <Badge tone="ok">Saved · {s!.marked} marked</Badge> : <Badge tone="warn">Not taken yet</Badge>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button onClick={() => setSt(Object.fromEntries(rows.map((r) => [r.studentId, 'present'])))}>Mark all present</Button>
              <Button
                variant="primary"
                disabled={act.busy || rows.length === 0}
                onClick={async () => {
                  setSaved(false)
                  const r = await act.run(() =>
                    api(`~/sessions/${sessionId}/attendance`, { method: 'PUT', body: { records: Object.entries(st).map(([studentId, status]) => ({ studentId, status })) } }),
                  )
                  if (r) {
                    setSaved(true)
                    sheet.reload()
                    roster.reload()
                    onSaved()
                  }
                }}
              >
                {act.busy ? 'Saving…' : 'Save attendance'}
              </Button>
            </div>
          </div>
          <ErrorNote error={act.error} />
          {saved && <Notice tone="ok">Attendance saved.</Notice>}
          <Card as="div" className="grid grid-cols-2 gap-3 p-[18px] sm:grid-cols-4">
            {(
              [
                ['Present', counts.present, 'text-ok'],
                ['Late', counts.late, 'text-warn'],
                ['Absent', counts.absent, 'text-bad'],
                ['Excused', counts.excused, ''],
              ] as const
            ).map(([l, n, c]) => (
              <div key={l}>
                <div className="text-[13px] text-muted">{l}</div>
                <div className={cn('font-serif text-[26px] leading-[1.1] font-semibold', c)}>{n}</div>
              </div>
            ))}
          </Card>
          <Card className="overflow-hidden">
            <CardToolbar>
              <H2>Roll call</H2>
              <span className="text-[13px] text-muted">Unmarked students default to Present — change anyone who wasn’t there, then save.</span>
            </CardToolbar>
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Overall</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && <EmptyRow cols={3}>No active students in this batch.</EmptyRow>}
                {rows.map((r) => (
                  <tr key={r.studentId}>
                    <Td v="strong">{r.name}</Td>
                    <Td>{pct(overall(r.studentId))}</Td>
                    <Td>
                      <div role="group" aria-label={`Attendance for ${r.name}`} className="inline-flex overflow-hidden rounded-lg border border-field">
                        {ATT_OPTS.map((o) => {
                          const on = st[r.studentId] === o.id
                          return (
                            <button
                              key={o.id}
                              type="button"
                              aria-pressed={on}
                              onClick={() => setSt({ ...st, [r.studentId]: o.id })}
                              className={cn(
                                'h-9 cursor-pointer border-0 border-r border-line px-3 text-[13px] last:border-r-0',
                                on ? cn(o.on, 'font-semibold') : 'bg-surface text-muted hover:bg-subtle',
                              )}
                            >
                              {ATT[o.id]}
                            </button>
                          )
                        })}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </>
      )}
    </Async>
  )
}

/* ============ Create assignment ============ */

type Crit = { id: number; name: string; description: string; weight: number }

export function CreateAssignment() {
  const { batches, batch, setBatchId } = useBatchPicker()
  const modules = useApi<List<Module>>(batch ? `~/batches/${batch.id}/modules` : null)
  const nav = useNavigate()
  const act = useAction()
  const [rows, setRows] = useState<Crit[]>([
    { id: 1, name: 'Functionality', description: 'Works as described, without errors', weight: 40 },
    { id: 2, name: 'Code quality', description: 'Readable, clear names, no dead code', weight: 30 },
    { id: 3, name: 'Deployment & README', description: 'Live link works; README explains setup', weight: 30 },
  ])
  const [next, setNext] = useState(4)
  const [f, setF] = useState({ title: '', brief: '', moduleId: '', dueDate: '', dueTime: '23:59', passScore: '60', maxAttempts: '' })
  const total = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0)
  const update = (id: number, patch: Partial<Crit>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  const submit = async (status: 'draft' | 'published') => {
    if (!batch) return
    const r = await act.run(() =>
      api<Assignment>('~/assignments', {
        body: {
          batchId: batch.id,
          moduleId: f.moduleId || null,
          title: f.title,
          brief: f.brief || null,
          dueAt: f.dueDate ? new Date(`${f.dueDate}T${f.dueTime || '23:59'}`).toISOString() : null,
          passScore: Number(f.passScore) || 60,
          maxAttempts: f.maxAttempts ? Number(f.maxAttempts) : null,
          status,
          rubric: rows.map(({ name, description, weight }) => ({ name, description: description || null, weight: Number(weight) })),
        },
      }),
    )
    if (r) nav(`/instructor/assignments?id=${r.id}`)
  }

  return (
    <AppShell role="instructor">
      <PageHeader
        breadcrumb={[{ label: 'Assignments', to: '/instructor/assignments' }, { label: 'New assignment' }]}
        title="New assignment"
        actions={
          <>
            <Button disabled={act.busy || !f.title} onClick={() => submit('draft')}>
              Save draft
            </Button>
            <Button variant="primary" disabled={act.busy || !f.title || total !== 100} onClick={() => submit('published')}>
              Publish to batch
            </Button>
          </>
        }
      />
      <ErrorNote error={act.error} />
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[2_1_520px] flex-col gap-6">
          <Card className="flex flex-col gap-5 p-6">
            <H2>Details</H2>
            <Field label="Title">
              <Input value={f.title} onChange={set('title')} placeholder="e.g. Hooks: useState & useEffect" required />
            </Field>
            <Field label="Brief" hint="What students should build, and links to any starter repo.">
              <Textarea rows={7} value={f.brief} onChange={set('brief')} />
            </Field>
          </Card>
          <Card className="flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <H2>Rubric</H2>
                <p className="m-0 mt-1 text-[13px] text-muted">Mentors score each criterion. Weights must add up to 100.</p>
              </div>
              <Badge tone={total === 100 ? 'ok' : 'warn'}>Total weight: {total}</Badge>
            </div>
            <div className="flex flex-col gap-2.5">
              {rows.map((r) => (
                <div key={r.id} className="flex flex-wrap items-end gap-2.5 rounded-lg border border-line-soft bg-subtle p-3.5">
                  <Field label="Criterion" className="flex-[1_1_180px]">
                    <Input value={r.name} onChange={(e) => update(r.id, { name: e.target.value })} />
                  </Field>
                  <Field label="What good looks like" className="flex-[2_1_240px]">
                    <Input value={r.description} onChange={(e) => update(r.id, { description: e.target.value })} />
                  </Field>
                  <Field label="Weight" className="flex-[0_0_96px]">
                    <Input type="number" min={1} max={100} value={r.weight} onChange={(e) => update(r.id, { weight: Number(e.target.value) })} />
                  </Field>
                  <button
                    type="button"
                    aria-label="Remove criterion"
                    onClick={() => setRows(rows.filter((x) => x.id !== r.id))}
                    className="inline-flex size-11 flex-none cursor-pointer items-center justify-center rounded-lg border border-field bg-surface text-muted hover:text-bad"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <Button
              className="self-start"
              onClick={() => {
                setRows([...rows, { id: next, name: '', description: '', weight: Math.max(0, 100 - total) }])
                setNext(next + 1)
              }}
            >
              Add criterion
            </Button>
          </Card>
        </div>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
          <Card className="flex flex-col gap-[18px] p-6">
            <H2>Settings</H2>
            <Field label="Batch">
              <Select value={batch?.id ?? ''} onChange={(e) => setBatchId(e.target.value)}>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.programName} · {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Module" optional>
              <Select value={f.moduleId} onChange={set('moduleId')}>
                <option value="">None</option>
                {modules.data?.data.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Due date">
                <Input type="date" value={f.dueDate} onChange={set('dueDate')} />
              </Field>
              <Field label="Time">
                <Input type="time" value={f.dueTime} onChange={set('dueTime')} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pass score">
                <Input type="number" min={0} max={100} value={f.passScore} onChange={set('passScore')} />
              </Field>
              <Field label="Max attempts" optional>
                <Input type="number" min={1} value={f.maxAttempts} onChange={set('maxAttempts')} placeholder="Unlimited" />
              </Field>
            </div>
          </Card>
          <div className="rounded-[10px] bg-brand-soft p-[18px] text-sm leading-normal text-brand">
            Students submit a GitHub repository and/or live URL. Mentors score the rubric and approve or request changes.
          </div>
        </aside>
      </div>
    </AppShell>
  )
}

/* ============ Announcements ============ */

export function Announcements() {
  const { current } = useSession()
  const staff = current?.role === 'owner' || current?.role === 'admin'
  const { batch, picker } = useBatchPicker()
  const list = useApi<List<Announcement>>(batch ? `~/announcements?batchId=${batch.id}` : '~/announcements')
  const all = useApi<List<Announcement>>('~/announcements')
  const act = useAction()
  const [f, setF] = useState({ title: '', body: '', pinned: false, everyone: false })
  const [posted, setPosted] = useState(false)
  // batch filter on the server only narrows batch-specific posts; include academy-wide ones too
  const posts = [...(list.data?.data ?? []), ...(all.data?.data ?? []).filter((a) => !a.batchId && !list.data?.data.some((x) => x.id === a.id))].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt),
  )

  return (
    <AppShell role="instructor">
      <PageHeader eyebrow={batch ? `${batch.programName} · ${batch.name}` : 'Academy'} title="Announcements" actions={picker} />
      <Card
        as="form"
        className="flex flex-col gap-4 p-6"
      >
        <ErrorNote error={act.error} />
        {posted && <Notice tone="ok">Posted.</Notice>}
        <Field label="Subject">
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Friday class moves to 8 PM" />
        </Field>
        <Field label="Message">
          <Textarea rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder={f.everyone ? 'Write to everyone in the academy…' : 'Write to the whole batch…'} />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4">
            <Checkbox label="Pin to top" checked={f.pinned} onChange={(v) => setF({ ...f, pinned: v })} />
            {staff && <Checkbox label="Send to the whole academy" checked={f.everyone} onChange={(v) => setF({ ...f, everyone: v })} />}
          </div>
          <Button
            type="submit"
            variant="primary"
            disabled={act.busy || !f.title.trim() || !f.body.trim() || (!batch && !f.everyone)}
            onClick={async (e) => {
              e.preventDefault()
              setPosted(false)
              const r = await act.run(() => api('~/announcements', { body: { title: f.title, body: f.body, pinned: f.pinned, batchId: f.everyone ? null : batch?.id } }))
              if (r) {
                setF({ title: '', body: '', pinned: false, everyone: false })
                setPosted(true)
                list.reload()
                all.reload()
              }
            }}
          >
            {act.busy ? 'Posting…' : 'Post now'}
          </Button>
        </div>
        {current?.tenant.features.includes('integrations') ? (
          <span className="text-[13px] text-muted">Also posted to your Discord/Slack channels if connected in Settings.</span>
        ) : null}
      </Card>
      <section className="flex flex-col gap-3">
        <H2>Posted</H2>
        {list.data && posts.length === 0 && <p className="m-0 text-sm text-muted">Nothing posted yet.</p>}
        {posts.map((p) => (
          <Card as="article" key={p.id} className="flex flex-col gap-2.5 px-6 py-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h3 className="m-0 text-base font-semibold">{p.title}</h3>
                {p.pinned && <Badge tone="info">Pinned</Badge>}
                {!p.batchId && <Badge>Everyone</Badge>}
              </div>
              <span className="flex items-center gap-4 text-[13px] text-muted">
                {date(p.createdAt, { month: 'short', day: 'numeric' })} · {p.authorName ?? '—'}
                <TextButton
                  className="text-[13px]! text-muted! hover:text-bad!"
                  onClick={async () => {
                    if (!confirm('Delete this announcement?')) return
                    if (await act.run(() => api(`~/announcements/${p.id}`, { method: 'DELETE' }))) {
                      list.reload()
                      all.reload()
                    }
                  }}
                >
                  Delete
                </TextButton>
              </span>
            </div>
            <p className="m-0 text-sm leading-[1.6] whitespace-pre-line text-ink-2">{p.body}</p>
          </Card>
        ))}
      </section>
    </AppShell>
  )
}

/* ============ Course outline builder ============ */

export function CourseOutlineBuilder() {
  const { batch, picker, loading } = useBatchPicker()
  const mods = useApi<List<Module>>(batch ? `~/batches/${batch.id}/modules` : null)
  const asg = useApi<List<Assignment>>(batch ? `~/assignments?batchId=${batch.id}` : null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [sel, setSel] = useState<string | null>(null)
  const act = useAction()

  const modules = mods.data?.data ?? []
  const lessons = modules.flatMap((m) => m.lessons)
  const selected = lessons.find((l) => l.id === sel)
  const selMod = modules.findIndex((m) => m.id === selected?.moduleId) + 1

  const addLesson = async (moduleId: string) => {
    const r = await act.run(() => api<Lesson>(`~/modules/${moduleId}/lessons`, { body: { title: 'New lesson', kind: 'lesson', durationMin: 120 } }))
    if (r) {
      await mods.reload()
      setSel(r.id)
    }
  }

  return (
    <AppShell role="instructor">
      {loading && <Loading />}
      {!loading && !batch && <EmptyCard title="No batch yet">You need to be assigned to a batch to build its outline.</EmptyCard>}
      {batch && (
        <>
          <PageHeader
            eyebrow={`${batch.programName} · ${batch.name}`}
            title="Course outline"
            actions={
              <>
                {picker}
                <span className="text-[13px] text-muted">Changes save as you make them</span>
              </>
            }
          />
          <ErrorNote error={act.error ?? mods.error} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-4">
            <Stat size="sm" className="px-[18px]! py-4!" label="Modules" value={modules.length} />
            <Stat size="sm" className="px-[18px]! py-4!" label="Lessons" value={lessons.length} />
            <Stat size="sm" className="px-[18px]! py-4!" label="Visible to students" value={lessons.filter((l) => l.published).length} />
            <Stat size="sm" className="px-[18px]! py-4!" label="Graded assignments" value={asg.data?.data.length ?? 0} />
          </div>
          <div className="flex flex-wrap items-start gap-6">
            <div className="flex min-w-0 flex-[3_1_540px] flex-col gap-3.5">
              {mods.data && modules.length === 0 && <EmptyCard title="Start your outline">Add a module (e.g. “React fundamentals”), then add lessons to it.</EmptyCard>}
              {modules.map((m, i) => {
                const isOpen = open[m.id] ?? (i === 0 || m.lessons.some((l) => l.id === sel))
                return (
                  <Card key={m.id} className="overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen({ ...open, [m.id]: !isOpen })}
                      className="flex w-full cursor-pointer items-center gap-3.5 border-0 bg-surface px-5 py-4 text-left text-ink hover:bg-subtle"
                    >
                      <span className="inline-flex size-8 flex-none items-center justify-center rounded-lg bg-brand-soft font-serif text-base font-semibold text-brand">{i + 1}</span>
                      <span className="flex flex-1 flex-col gap-0.5">
                        <span className="font-serif text-lg font-semibold">{m.title}</span>
                        <span className="text-[13px] text-muted">
                          {m.lessons.length} lesson{m.lessons.length === 1 ? '' : 's'} · {m.lessons.filter((l) => l.published).length} visible
                        </span>
                      </span>
                      <span className="w-5 text-center text-xl text-muted">{isOpen ? '−' : '+'}</span>
                    </button>
                    {isOpen && (
                      <div className="border-t border-line-soft">
                        {m.lessons.map((l) => {
                          const on = l.id === sel
                          return (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() => setSel(l.id)}
                              className={cn(
                                'flex min-h-[52px] w-full cursor-pointer items-center gap-3 border-0 border-b border-line-faint py-2.5 pr-5 pl-5 text-left text-ink sm:pl-[66px]',
                                on ? 'bg-brand-tint' : 'bg-surface hover:bg-subtle',
                              )}
                            >
                              <span className={cn('flex-1 text-sm', on && 'font-semibold', !l.published && 'text-muted')}>
                                {l.title}
                                {!l.published && <span className="ml-2 text-xs font-normal">(hidden)</span>}
                              </span>
                              <Badge tone={KIND[l.kind].tone}>{KIND[l.kind].label}</Badge>
                              <span className="w-16 text-right text-[13px] text-muted">{duration(l.durationMin)}</span>
                            </button>
                          )
                        })}
                        <div className="flex flex-wrap gap-5 px-5 pt-2.5 pb-3.5 sm:pl-[66px]">
                          <TextButton disabled={act.busy} onClick={() => addLesson(m.id)}>
                            + Add lesson
                          </TextButton>
                          <TextButton
                            className="text-muted!"
                            onClick={async () => {
                              const title = prompt('Module name', m.title)
                              if (title?.trim() && (await act.run(() => api(`~/modules/${m.id}`, { method: 'PATCH', body: { title: title.trim() } })))) mods.reload()
                            }}
                          >
                            Rename
                          </TextButton>
                          <TextButton
                            className="text-muted! hover:text-bad!"
                            onClick={async () => {
                              if (!confirm(`Delete “${m.title}” and its ${m.lessons.length} lessons?`)) return
                              if (await act.run(() => api(`~/modules/${m.id}`, { method: 'DELETE' }))) mods.reload()
                            }}
                          >
                            Delete module
                          </TextButton>
                        </div>
                      </div>
                    )}
                  </Card>
                )
              })}
              <Button
                className="self-start border-dashed"
                disabled={act.busy}
                onClick={async () => {
                  const title = prompt('Module name', 'New module')
                  if (!title?.trim()) return
                  const r = await act.run(() => api<Module>(`~/batches/${batch.id}/modules`, { body: { title: title.trim() } }))
                  if (r) {
                    setOpen({ ...open, [r.id]: true })
                    mods.reload()
                  }
                }}
              >
                + Add module
              </Button>
            </div>
            <Card as="aside" className="flex min-w-0 flex-[2_1_320px] flex-col gap-[18px] p-6">
              {selected ? (
                <LessonEditor key={selected.id} lesson={selected} moduleNo={selMod} onChanged={mods.reload} onDeleted={() => { setSel(null); mods.reload() }} />
              ) : (
                <>
                  <H2>Edit lesson</H2>
                  <p className="m-0 text-sm text-muted">Pick a lesson on the left to edit it, or add a new one.</p>
                </>
              )}
            </Card>
          </div>
        </>
      )}
    </AppShell>
  )
}

function LessonEditor({ lesson, moduleNo, onChanged, onDeleted }: { lesson: Lesson; moduleNo: number; onChanged: () => void; onDeleted: () => void }) {
  const [v, setV] = useState({
    title: lesson.title,
    kind: lesson.kind,
    durationMin: lesson.durationMin ? String(lesson.durationMin) : '',
    content: lesson.content ?? '',
    resourceUrl: lesson.resourceUrl ?? '',
    published: lesson.published,
  })
  const [saved, setSaved] = useState(false)
  const act = useAction()
  const dirty =
    v.title !== lesson.title ||
    v.kind !== lesson.kind ||
    v.durationMin !== (lesson.durationMin ? String(lesson.durationMin) : '') ||
    v.content !== (lesson.content ?? '') ||
    v.resourceUrl !== (lesson.resourceUrl ?? '') ||
    v.published !== lesson.published
  return (
    <>
      <div className="flex items-center justify-between">
        <H2>Edit lesson</H2>
        <span className="text-[13px] text-muted">Module {moduleNo}</span>
      </div>
      <ErrorNote error={act.error} />
      <Field label="Title">
        <Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          <Select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as Lesson['kind'] })}>
            {Object.entries(KIND).map(([k, x]) => (
              <option key={k} value={k}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Minutes">
          <Input type="number" min={1} value={v.durationMin} onChange={(e) => setV({ ...v, durationMin: e.target.value })} />
        </Field>
      </div>
      <Field label="Learning goals / notes">
        <Textarea rows={4} value={v.content} onChange={(e) => setV({ ...v, content: e.target.value })} />
      </Field>
      <Field label="Resource link" optional>
        <Input type="url" value={v.resourceUrl} onChange={(e) => setV({ ...v, resourceUrl: e.target.value })} placeholder="https://…" />
      </Field>
      <Checkbox className="border-t border-line-soft pt-3.5" label="Visible to students" checked={v.published} onChange={(x) => setV({ ...v, published: x })} />
      <div className="flex flex-wrap gap-2.5">
        <Button
          variant="primary"
          disabled={!dirty || act.busy || !v.title.trim()}
          onClick={async () => {
            setSaved(false)
            const r = await act.run(() =>
              api(`~/lessons/${lesson.id}`, {
                method: 'PATCH',
                body: {
                  title: v.title.trim(),
                  kind: v.kind,
                  durationMin: v.durationMin ? Number(v.durationMin) : null,
                  content: v.content || null,
                  resourceUrl: v.resourceUrl || null,
                  published: v.published,
                },
              }),
            )
            if (r) {
              setSaved(true)
              onChanged()
            }
          }}
        >
          {act.busy ? 'Saving…' : saved && !dirty ? 'Saved' : 'Save lesson'}
        </Button>
        <Button
          variant="danger"
          onClick={async () => {
            if (!confirm(`Delete “${lesson.title}”?`)) return
            if (await act.run(() => api(`~/lessons/${lesson.id}`, { method: 'DELETE' }))) onDeleted()
          }}
        >
          Delete lesson
        </Button>
      </div>
    </>
  )
}

/* ============ Assignments & submissions ============ */

export function InstructorAssignments() {
  const [params, setParams] = useSearchParams()
  const { batch, picker } = useBatchPicker()
  const list = useApi<List<Assignment>>(batch ? `~/assignments?batchId=${batch.id}` : null)
  const items = list.data?.data ?? []
  const cur = items.find((a) => a.id === params.get('id')) ?? items[0]
  const subs = useApi<{ data: Submission[]; notSubmitted: { studentId: string; studentName: string }[] }>(cur ? `~/assignments/${cur.id}/submissions` : null)
  const act = useAction()

  const setStatus = async (status: Assignment['status']) => {
    if (cur && (await act.run(() => api(`~/assignments/${cur.id}`, { method: 'PATCH', body: { status } })))) list.reload()
  }

  return (
    <AppShell role="instructor">
      <PageHeader
        eyebrow={batch ? `${batch.programName} · ${batch.name}` : 'Assignments'}
        title="Assignments"
        actions={
          <>
            {picker}
            <ButtonLink to="/instructor/assignments/new" variant="primary">
              New assignment
            </ButtonLink>
          </>
        }
      />
      <ErrorNote error={act.error ?? list.error} />
      <Card className="overflow-hidden">
        <Table>
          <thead>
            <tr>
              <Th>Assignment</Th>
              <Th>Due</Th>
              <Th>Submitted</Th>
              <Th>Approved</Th>
              <Th>To review</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {list.data && items.length === 0 && (
              <EmptyRow cols={6}>
                No assignments yet. <TextLink to="/instructor/assignments/new">Create one</TextLink>
              </EmptyRow>
            )}
            {items.map((r) => (
              <tr key={r.id} className={r.id === cur?.id ? 'bg-brand-tint' : 'hover:bg-subtle'}>
                <Td>
                  <TextButton onClick={() => setParams({ id: r.id })}>{r.title}</TextButton>
                </Td>
                <Td v="muted" nowrap>
                  {shortDate(r.dueAt)}
                </Td>
                <Td className="min-w-[130px]">
                  <div className="mb-1.5 text-[13px]">
                    {r.submittedCount} / {r.studentCount}
                  </div>
                  <Progress value={r.studentCount ? Math.round(((r.submittedCount ?? 0) / r.studentCount) * 100) : 0} />
                </Td>
                <Td>{r.approvedCount}</Td>
                <Td>{r.pendingReview ? <Badge tone="info">{r.pendingReview}</Badge> : '—'}</Td>
                <Td>
                  <Badge tone={ASG_STATUS[r.status].tone}>{ASG_STATUS[r.status].label}</Badge>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      {cur && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <H2>{cur.title}</H2>
              <p className="m-0 mt-1 text-[13px] text-muted">
                Due {dateTime(cur.dueAt)} · {cur.submittedCount} of {cur.studentCount} submitted · {subs.data?.notSubmitted.length ?? 0} not yet submitted
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {cur.status === 'draft' && (
                <Button variant="primary" disabled={act.busy} onClick={() => setStatus('published')}>
                  Publish
                </Button>
              )}
              {cur.status === 'published' && (
                <Button disabled={act.busy} onClick={() => setStatus('closed')}>
                  Close submissions
                </Button>
              )}
              {cur.status === 'closed' && (
                <Button disabled={act.busy} onClick={() => setStatus('published')}>
                  Reopen
                </Button>
              )}
              {!!cur.pendingReview && <ButtonLink to={`/mentor?assignmentId=${cur.id}`}>Review submissions</ButtonLink>}
            </div>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Submitted</Th>
                <Th>Repository</Th>
                <Th>Attempt</Th>
                <Th>Score</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {subs.data?.data.map((s) => (
                <tr key={s.id}>
                  <Td v="strong">{s.studentName}</Td>
                  <Td v="muted" nowrap>
                    {dateTime(s.submittedAt)}
                  </Td>
                  <Td>
                    {s.repoUrl ? (
                      <a href={s.repoUrl} target="_blank" rel="noreferrer" className="font-mono text-[13px] font-medium no-underline">
                        {s.repoUrl.replace(/^https?:\/\/(www\.)?github\.com\//, '')}
                      </a>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                  <Td>#{s.attempt}</Td>
                  <Td>{s.score ?? '—'}</Td>
                  <Td>
                    {s.status === 'submitted' || s.status === 'resubmitted' ? (
                      <Link to={`/mentor/review/${s.id}`} className="no-underline">
                        <Badge tone={SUB[s.status].tone}>{SUB[s.status].label} →</Badge>
                      </Link>
                    ) : (
                      <Badge tone={SUB[s.status].tone}>{SUB[s.status].label}</Badge>
                    )}
                  </Td>
                </tr>
              ))}
              {subs.data?.notSubmitted.map((s) => (
                <tr key={s.studentId}>
                  <Td v="strong">{s.studentName}</Td>
                  <Td v="muted">—</Td>
                  <Td v="muted">—</Td>
                  <Td v="muted">—</Td>
                  <Td v="muted">—</Td>
                  <Td>
                    <Badge tone="bad">Missing</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </AppShell>
  )
}
