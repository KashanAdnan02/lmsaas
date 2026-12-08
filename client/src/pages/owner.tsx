import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AppShell } from '../components/AppShell'
import { Async, CopyButton, EmptyCard, EmptyRow, ErrorNote, Loading, Notice, Panel } from '../components/data'
import {
  Avatar,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardToolbar,
  Field,
  H2,
  Input,
  KV,
  PageHeader,
  Progress,
  SearchInput,
  Segmented,
  Select,
  Stat,
  Table,
  Td,
  TextButton,
  TextLink,
  Textarea,
  Th,
  UnderlineTabs,
  cn,
} from '../components/ui'
import { api, ApiError, download } from '../lib/api'
import {
  ago,
  atRisk,
  batchWeek,
  date,
  dateTime,
  ENROLL,
  FEE,
  firstName,
  greeting,
  money,
  pct,
  ROLE_LABEL,
  ROLE_TONE,
  shortDate,
  today,
  usd,
} from '../lib/format'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'
import type { Assignment, Batch, Billing, Enrollment, Invite, List, Member, Program, Session, Student, Tenant } from '../lib/types'

type Dashboard = {
  plan: { id: string; name: string }
  usage: Billing['usage']
  students: { active: number; atRisk: number }
  fees: { collected: number; outstanding: number; overdueCount: number }
  attendanceRate30d: number | null
  reviewBacklog: { count: number; oldestSubmittedAt: string | null }
  upcomingClasses: { id: string; title: string; startsAt: string; batchName: string }[]
}

const instructorOf = (b: Batch) => b.staff.filter((s) => s.role === 'instructor').map((s) => s.name).join(', ') || '—'

/* ============ Owner dashboard ============ */

export function OwnerDashboard() {
  const { user } = useSession()
  const dash = useApi<Dashboard>('~/dashboard')
  const students = useApi<List<Student>>('~/students')
  const batches = useApi<List<Batch>>('~/batches?status=active')

  const risky = useMemo(
    () => (students.data?.data ?? []).flatMap((s) => s.enrollments.filter((e) => e.status === 'active' && atRisk(e))).slice(0, 8),
    [students.data],
  )

  return (
    <AppShell role="owner">
      <PageHeader
        eyebrow={today()}
        title={`${greeting()}, ${firstName(user?.name)}`}
        actions={
          <>
            <ButtonLink to="/owner/people">Invite people</ButtonLink>
            <ButtonLink to="/owner/batches?new=batch" variant="primary">
              New batch
            </ButtonLink>
          </>
        }
      />
      <Async {...dash}>
        {(d) => (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
            <Stat label="Active students" value={d.usage.activeStudents} note={`Across ${d.usage.liveBatches} running batch${d.usage.liveBatches === 1 ? '' : 'es'}`} />
            <Stat label="Average attendance" value={pct(d.attendanceRate30d)} note="Last 30 days" />
            <Stat
              label="Awaiting review"
              value={d.reviewBacklog.count}
              note={d.reviewBacklog.oldestSubmittedAt ? `Oldest waiting ${ago(d.reviewBacklog.oldestSubmittedAt).replace(' ago', '')}` : 'All caught up'}
            />
            <Stat label="Fees collected" value={money(d.fees.collected)} note={`${d.fees.overdueCount} student${d.fees.overdueCount === 1 ? '' : 's'} overdue`} />
            <Stat label="Outstanding fees" value={money(d.fees.outstanding)} valueClass={d.fees.outstanding ? 'text-bad' : undefined} />
          </div>
        )}
      </Async>
      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[2_1_560px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-4">
            <div>
              <H2>Students at risk</H2>
              <p className="m-0 mt-1 text-[13px] text-muted">Attendance under 75% or fees overdue</p>
            </div>
            <TextLink to="/owner/students">All students</TextLink>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Batch</Th>
                <Th>Attendance</Th>
                <Th>Approved</Th>
                <Th>Fees</Th>
              </tr>
            </thead>
            <tbody>
              {students.loading && !students.data && <EmptyRow cols={5}>Loading…</EmptyRow>}
              {students.data && risky.length === 0 && <EmptyRow cols={5}>No one is at risk right now.</EmptyRow>}
              {risky.map((e) => (
                <tr key={e.enrollmentId}>
                  <Td v="strong">{e.studentName}</Td>
                  <Td v="muted">
                    {e.programName} · {e.batchName}
                  </Td>
                  <Td>
                    <Badge tone={e.attendanceRate !== null && e.attendanceRate < 75 ? (e.attendanceRate < 65 ? 'bad' : 'warn') : 'neutral'}>{pct(e.attendanceRate)}</Badge>
                  </Td>
                  <Td>
                    {e.assignmentsApproved} / {e.assignmentsTotal}
                  </Td>
                  <Td>
                    <Badge tone={FEE[e.feeStatus].tone}>{FEE[e.feeStatus].label}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card className="flex min-w-0 flex-[1_1_300px] flex-col gap-[18px] p-5">
          <div className="flex items-center justify-between">
            <H2>Running batches</H2>
            <TextLink to="/owner/batches">All</TextLink>
          </div>
          {batches.data?.data.length === 0 && <p className="m-0 text-sm text-muted">No running batches yet.</p>}
          {batches.data?.data.map((b) => {
            const w = batchWeek(b.startDate, b.endDate)
            return (
              <Link key={b.id} to={`/owner/batches/${b.id}`} className="flex flex-col gap-2 text-ink no-underline hover:text-ink">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="font-medium">
                    {b.programName} · {b.name}
                  </span>
                  {w?.total && (
                    <span className="flex-none text-muted">
                      Week {w.week} of {w.total}
                    </span>
                  )}
                </div>
                <Progress value={w?.total ? Math.round((w.week / w.total) * 100) : 0} />
                <div className="text-[13px] text-muted">{b.studentCount} students</div>
              </Link>
            )
          })}
        </Card>
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <Card className="flex min-w-0 flex-[2_1_560px] flex-col gap-1 p-5">
          <H2 className="mb-3">Upcoming classes</H2>
          {dash.data?.upcomingClasses.length === 0 && <p className="m-0 text-sm text-muted">No classes scheduled.</p>}
          {dash.data?.upcomingClasses.map((c) => (
            <div key={c.id} className="flex justify-between gap-4 border-t border-line-soft py-3 text-sm">
              <span>
                <strong className="font-semibold">{c.title}</strong> · {c.batchName}
              </span>
              <span className="flex-none text-[13px] text-muted">{dateTime(c.startsAt)}</span>
            </div>
          ))}
        </Card>
        {dash.data && (
          <Card className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 p-5">
            <H2>{dash.data.plan.name} plan</H2>
            <div className="flex justify-between text-sm">
              <span>Active students</span>
              <span className="font-semibold">
                {dash.data.usage.activeStudents} / {dash.data.usage.maxStudents}
              </span>
            </div>
            <Progress value={Math.min(100, Math.round((dash.data.usage.activeStudents / dash.data.usage.maxStudents) * 100))} />
            <p className="m-0 text-[13px] leading-normal text-muted">Alumni don't count toward your limit.</p>
            <ButtonLink to="/owner/billing" className="self-start">
              Manage plan
            </ButtonLink>
          </Card>
        )}
      </div>
    </AppShell>
  )
}

/* ============ Manage students ============ */

function parseCsvStudents(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.split(/[,\t;]/).map((x) => x.trim()))
    .filter((p) => p.length >= 2 && /@/.test(p[1]))
    .map(([name, email]) => ({ name, email }))
}

export function ManageStudents() {
  const [q, setQ] = useState('')
  const [batchId, setBatchId] = useState('')
  const [status, setStatus] = useState('')
  const [fee, setFee] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [panel, setPanel] = useState<'add' | 'import' | null>(null)
  const [inviteUrl, setInviteUrl] = useState<string | null>(null)
  const qs = new URLSearchParams({ ...(q && { q }), ...(batchId && { batchId }), ...(status && { status }) }).toString()
  const list = useApi<List<Student>>(`~/students${qs ? `?${qs}` : ''}`)
  const batches = useApi<List<Batch>>('~/batches')
  const act = useAction()

  const rows = (list.data?.data ?? []).filter((s) => !fee || s.enrollments.some((e) => e.feeStatus === fee || (fee === 'due' && e.feeStatus === 'partial')))
  const sel = rows.find((s) => s.id === openId) ?? rows[0]
  const liveBatches = (batches.data?.data ?? []).filter((b) => b.status === 'active' || b.status === 'upcoming')

  const enrollmentAction = async (e: Enrollment, s: 'active' | 'paused' | 'withdrawn') => {
    if (s === 'withdrawn' && !confirm(`Remove ${e.studentName} from ${e.batchName}?`)) return
    if (await act.run(() => api(`~/students/enrollments/${e.enrollmentId}`, { method: 'PATCH', body: { status: s } }))) list.reload()
  }

  return (
    <AppShell role="owner">
      <PageHeader
        eyebrow={`Academy · ${list.data?.data.filter((s) => s.enrollments.some((e) => e.status === 'active')).length ?? '…'} active`}
        title="Students"
        actions={
          <>
            <Button onClick={() => setPanel('import')}>Import CSV</Button>
            <Button onClick={() => act.run(() => download('~/students/export.csv', 'students.csv'))}>Export</Button>
            <Button variant="primary" onClick={() => setPanel('add')}>
              Add student
            </Button>
          </>
        }
      />
      <ErrorNote error={act.error} />
      {inviteUrl && (
        <Notice tone="ok">
          Student added. Send them this link to set their password: <code className="break-all">{inviteUrl}</code> <CopyButton text={inviteUrl} />
        </Notice>
      )}
      {panel === 'add' && (
        <Panel title="Add a student" onClose={() => setPanel(null)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const body = {
                name: String(f.get('name')),
                email: String(f.get('email')),
                batchId: String(f.get('batchId')) || undefined,
                feeTotal: f.get('feeTotal') ? Number(f.get('feeTotal')) : undefined,
                feeDueDate: String(f.get('feeDueDate')) || undefined,
              }
              const r = await act.run(() => api<{ inviteUrl: string | null; student: Student }>('~/students', { body }))
              if (r) {
                setInviteUrl(r.inviteUrl)
                setPanel(null)
                setOpenId(r.student.id)
                list.reload()
              }
            }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Full name">
                <Input name="name" required />
              </Field>
              <Field label="Email">
                <Input name="email" type="email" required />
              </Field>
              <Field label="Batch">
                <Select name="batchId" defaultValue={liveBatches[0]?.id}>
                  <option value="">No batch yet</option>
                  {liveBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.programName} · {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Total fee (Rs)" hint="Leave empty to use the program's default fee." optional>
                <Input name="feeTotal" type="number" min={0} />
              </Field>
              <Field label="Fee due date" optional>
                <Input name="feeDueDate" type="date" />
              </Field>
            </div>
            <Button type="submit" variant="primary" className="self-start" disabled={act.busy}>
              {act.busy ? 'Adding…' : 'Add student'}
            </Button>
          </form>
        </Panel>
      )}
      {panel === 'import' && (
        <Panel title="Import students" onClose={() => setPanel(null)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const students = parseCsvStudents(String(f.get('rows')))
              if (!students.length) return act.setError(new ApiError(400, 'bad_request', 'Add at least one line like: Ayesha Noor, ayesha@example.com'))
              const r = await act.run(() => api<{ imported: number }>('~/students/import', { body: { batchId: f.get('batchId'), students } }))
              if (r) {
                setPanel(null)
                list.reload()
              }
            }}
          >
            <Field label="Batch">
              <Select name="batchId" required>
                {liveBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.programName} · {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Students" hint="One per line: name, email — or choose a CSV file.">
              <Textarea name="rows" rows={6} placeholder={'Ayesha Noor, ayesha@example.com\nAli Raza, ali@example.com'} id="import-rows" />
            </Field>
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              className="text-sm"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (file) (document.getElementById('import-rows') as HTMLTextAreaElement).value = await file.text()
              }}
            />
            <Button type="submit" variant="primary" className="self-start" disabled={act.busy}>
              {act.busy ? 'Importing…' : 'Import'}
            </Button>
          </form>
        </Panel>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-[2_1_240px]">
          <span className="sr-only">Search students</span>
          <Input type="search" placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Field label="Batch" className="flex-[1_1_180px]">
          <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">All batches</option>
            {batches.data?.data.map((b) => (
              <option key={b.id} value={b.id}>
                {b.programName} · {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status" className="flex-[1_1_150px]">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="withdrawn">Withdrawn</option>
            <option value="completed">Completed</option>
          </Select>
        </Field>
        <Field label="Fees" className="flex-[1_1_150px]">
          <Select value={fee} onChange={(e) => setFee(e.target.value)}>
            <option value="">Any</option>
            <option value="paid">Paid</option>
            <option value="due">Due</option>
            <option value="overdue">Overdue</option>
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[3_1_560px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle px-4 py-3 text-sm">
            <span>
              <strong>{rows.length}</strong> student{rows.length === 1 ? '' : 's'}
              {batchId && ` · ${batches.data?.data.find((b) => b.id === batchId)?.name ?? ''}`}
            </span>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Batch</Th>
                <Th>Attendance</Th>
                <Th>Approved</Th>
                <Th>Fees</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {list.error && (
                <EmptyRow cols={6}>
                  <ErrorNote error={list.error} />
                </EmptyRow>
              )}
              {!list.data && list.loading && <EmptyRow cols={6}>Loading…</EmptyRow>}
              {list.data && rows.length === 0 && <EmptyRow cols={6}>No students match. Add your first student with “Add student”.</EmptyRow>}
              {rows.map((s) => {
                const e = s.enrollments.find((x) => x.status === 'active') ?? s.enrollments[0]
                return (
                  <tr key={s.id} className={s.id === sel?.id ? 'bg-brand-tint' : 'hover:bg-subtle'}>
                    <Td>
                      <button type="button" onClick={() => setOpenId(s.id)} className="flex cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left">
                        <Avatar name={s.name} size="sm" />
                        <span className="flex flex-col gap-0.5">
                          <span className="text-sm font-medium text-brand">{s.name}</span>
                          <span className="text-xs text-muted">{s.email}</span>
                        </span>
                      </button>
                    </Td>
                    <Td v="muted">{e ? e.batchName : '—'}</Td>
                    <Td>{pct(e?.attendanceRate)}</Td>
                    <Td>{e ? `${e.assignmentsApproved} / ${e.assignmentsTotal}` : '—'}</Td>
                    <Td>{e && <Badge tone={FEE[e.feeStatus].tone}>{FEE[e.feeStatus].label}</Badge>}</Td>
                    <Td>
                      {!s.activated ? (
                        <Badge tone="warn">Invited</Badge>
                      ) : e ? (
                        <Badge tone={atRisk(e) && e.status === 'active' ? 'bad' : ENROLL[e.status].tone}>{atRisk(e) && e.status === 'active' ? 'At risk' : ENROLL[e.status].label}</Badge>
                      ) : (
                        <Badge>No batch</Badge>
                      )}
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        </Card>
        {sel && (
          <Card as="aside" className="flex min-w-0 flex-[1_1_300px] flex-col gap-[18px] p-6">
            <div className="flex items-center gap-3.5">
              <Avatar name={sel.name} size="lg" tone="brand" />
              <div className="flex flex-col items-start gap-1">
                <H2>{sel.name}</H2>
                <Badge tone={sel.memberStatus === 'active' ? 'ok' : 'bad'}>{sel.memberStatus === 'active' ? 'Active' : 'Suspended'}</Badge>
              </div>
            </div>
            <dl className="m-0 flex flex-col gap-2.5 text-sm">
              <KV k="Email">{sel.email}</KV>
              <KV k="Account">{sel.activated ? 'Activated' : 'Invite not accepted yet'}</KV>
              <KV k="Joined">{date(sel.joinedAt)}</KV>
            </dl>
            {sel.enrollments.map((e) => (
              <div key={e.enrollmentId} className="flex flex-col gap-3 rounded-lg border border-line-soft p-3.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold">
                    {e.programName} · {e.batchName}
                  </span>
                  <Badge tone={ENROLL[e.status].tone}>{ENROLL[e.status].label}</Badge>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    ['Attendance', pct(e.attendanceRate)],
                    ['Fee balance', money(e.feeBalance)],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg border border-line-soft bg-subtle p-3">
                      <div className="text-xs text-muted">{k}</div>
                      <div className="font-serif text-[20px] font-semibold">{v}</div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {e.status === 'active' && (
                    <Button size="sm" onClick={() => enrollmentAction(e, 'paused')}>
                      Pause
                    </Button>
                  )}
                  {(e.status === 'paused' || e.status === 'withdrawn') && (
                    <Button size="sm" onClick={() => enrollmentAction(e, 'active')}>
                      Reactivate
                    </Button>
                  )}
                  {e.status !== 'withdrawn' && e.status !== 'completed' && (
                    <Button size="sm" variant="danger" onClick={() => enrollmentAction(e, 'withdrawn')}>
                      Remove from batch
                    </Button>
                  )}
                </div>
              </div>
            ))}
            <EnrollForm student={sel} batches={liveBatches.filter((b) => !sel.enrollments.some((e) => e.batchId === b.id && e.status === 'active'))} onDone={list.reload} />
            <ButtonLink to="/owner/fees">View fees</ButtonLink>
          </Card>
        )}
      </div>
    </AppShell>
  )
}

function EnrollForm({ student, batches, onDone }: { student: Student; batches: Batch[]; onDone: () => void }) {
  const act = useAction()
  const [batchId, setBatchId] = useState('')
  if (!batches.length) return null
  return (
    <form
      className="flex flex-col gap-2 border-t border-line-soft pt-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!batchId) return
        if (await act.run(() => api(`~/students/${student.id}/enrollments`, { body: { batchId } }))) {
          setBatchId('')
          onDone()
        }
      }}
    >
      <ErrorNote error={act.error} />
      <Field label="Enrol in another batch">
        <Select compact value={batchId} onChange={(e) => setBatchId(e.target.value)}>
          <option value="">Choose a batch…</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.programName} · {b.name}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" size="sm" className="self-start" disabled={!batchId || act.busy}>
        Enrol
      </Button>
    </form>
  )
}

/* ============ Fees & payments (owner) ============ */

type FeeRow = Pick<Enrollment, 'enrollmentId' | 'studentId' | 'studentName' | 'studentEmail' | 'batchId' | 'batchName' | 'feeTotal' | 'feePaid' | 'feeBalance' | 'feeDueDate' | 'feeStatus' | 'lastPaymentAt'>
type FeesResponse = {
  summary: { billed: number; collected: number; outstanding: number; overdue: number; overdueCount: number; collectedThisMonth: number; counts: Record<string, number> }
  data: FeeRow[]
}
type Payment = { id: string; enrollmentId: string; studentName: string; batchName: string; amount: number; method: string; reference: string | null; paidAt: string; recordedBy: string | null }

const METHOD_LABEL: Record<string, string> = { cash: 'Cash', bank_transfer: 'Bank transfer', card: 'Card', wallet: 'Mobile wallet', other: 'Other' }

export function OwnerFees() {
  const [tab, setTab] = useState<'all' | 'paid' | 'outstanding' | 'overdue'>('all')
  const [batchId, setBatchId] = useState('')
  const [target, setTarget] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const qs = new URLSearchParams({ ...(tab !== 'all' && { status: tab }), ...(batchId && { batchId }) }).toString()
  const fees = useApi<FeesResponse>(`~/fees${qs ? `?${qs}` : ''}`)
  const all = useApi<FeesResponse>('~/fees?status=outstanding')
  const payments = useApi<List<Payment>>('~/fees/payments')
  const batches = useApi<List<Batch>>('~/batches')
  const programs = useApi<List<Program>>('~/programs')
  const act = useAction()

  const s = fees.data?.summary
  const c = s?.counts ?? {}
  const outstanding = all.data?.data ?? []
  const chosen = outstanding.find((r) => r.enrollmentId === target) ?? outstanding[0]

  return (
    <AppShell role="owner">
      <PageHeader
        eyebrow={`Student fees · ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`}
        title="Fees & payments"
        actions={<Button onClick={() => act.run(() => download('~/fees/export.csv', 'fees.csv'))}>Export CSV</Button>}
      />
      <ErrorNote error={act.error ?? fees.error} />
      {s && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          <Stat label="Collected so far" value={money(s.collected)} note={`${s.billed ? Math.round((s.collected / s.billed) * 100) : 0}% of ${money(s.billed)} billed`}>
            <Progress value={s.billed ? Math.round((s.collected / s.billed) * 100) : 0} />
          </Stat>
          <Stat label="Collected this month" value={money(s.collectedThisMonth)} />
          <Stat label="Outstanding" value={money(s.outstanding)} note={`${(c.due ?? 0) + (c.partial ?? 0) + (c.overdue ?? 0)} students with a balance`} />
          <Stat label="Overdue" value={`${s.overdueCount} student${s.overdueCount === 1 ? '' : 's'}`} valueClass={s.overdueCount ? 'text-bad' : undefined} note={money(s.overdue)} />
        </div>
      )}
      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[3_1_560px] overflow-hidden">
          <CardToolbar>
            <Segmented
              label="Fee status"
              value={tab}
              onChange={setTab}
              options={[
                { id: 'all', label: 'All' },
                { id: 'paid', label: `Paid · ${c.paid ?? 0}` },
                { id: 'outstanding', label: `Outstanding · ${(c.due ?? 0) + (c.partial ?? 0) + (c.overdue ?? 0)}` },
                { id: 'overdue', label: `Overdue · ${c.overdue ?? 0}` },
              ]}
            />
            <label className="flex-[0_1_240px]">
              <span className="sr-only">Batch</span>
              <Select compact value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                <option value="">All batches</option>
                {batches.data?.data.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.programName} · {b.name}
                  </option>
                ))}
              </Select>
            </label>
          </CardToolbar>
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Total</Th>
                <Th>Paid</Th>
                <Th>Balance</Th>
                <Th>Due</Th>
                <Th>Status</Th>
                <Th>
                  <span className="sr-only">Action</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {!fees.data && <EmptyRow cols={7}>Loading…</EmptyRow>}
              {fees.data?.data.length === 0 && <EmptyRow cols={7}>Nothing here.</EmptyRow>}
              {fees.data?.data.map((r) => (
                <tr key={r.enrollmentId}>
                  <Td>
                    <div className="font-medium">{r.studentName}</div>
                    <div className="mt-0.5 text-xs text-muted">{r.batchName}</div>
                  </Td>
                  <Td nowrap>{money(r.feeTotal)}</Td>
                  <Td nowrap>{money(r.feePaid)}</Td>
                  <Td nowrap v="strong">
                    {money(r.feeBalance)}
                  </Td>
                  <Td v="muted" nowrap>
                    {shortDate(r.feeDueDate)}
                  </Td>
                  <Td>
                    <Badge tone={FEE[r.feeStatus].tone}>{FEE[r.feeStatus].label}</Badge>
                  </Td>
                  <Td v="right" nowrap>
                    {r.feeBalance > 0 && <TextButton onClick={() => setTarget(r.enrollmentId)}>Record payment</TextButton>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
          <Card
            as="form"
            className="flex flex-col gap-4 p-6"
          >
            <H2>Record a payment</H2>
            <p className="m-0 text-[13px] leading-normal text-muted">For cash, bank transfers or wallet payments you received.</p>
            {saved && <Notice tone="ok">{saved}</Notice>}
            {outstanding.length === 0 ? (
              <p className="m-0 text-sm text-muted">Every student is paid up.</p>
            ) : (
              <RecordPayment
                key={chosen?.enrollmentId}
                rows={outstanding}
                chosen={chosen}
                onChoose={setTarget}
                onSaved={(msg) => {
                  setSaved(msg)
                  fees.reload()
                  all.reload()
                  payments.reload()
                }}
              />
            )}
          </Card>
          <Card className="flex flex-col gap-3 p-6">
            <H2 size="sm">Program fees</H2>
            {programs.data?.data.map((p) => (
              <div key={p.id} className="flex justify-between border-t border-line-soft py-2.5 text-sm">
                <span>{p.name}</span>
                <span className="font-medium">{money(p.defaultFee)}</span>
              </div>
            ))}
            <div className="text-[13px] text-muted">New enrollments get the program fee unless you set one for the student.</div>
          </Card>
        </aside>
      </div>
      <Card className="overflow-hidden">
        <div className="px-5 pt-5 pb-3">
          <H2>Recent payments</H2>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Student</Th>
              <Th>Amount</Th>
              <Th>Method</Th>
              <Th>Reference</Th>
              <Th>Recorded by</Th>
            </tr>
          </thead>
          <tbody>
            {payments.data?.data.length === 0 && <EmptyRow cols={6}>No payments recorded yet.</EmptyRow>}
            {payments.data?.data.slice(0, 20).map((p) => (
              <tr key={p.id}>
                <Td v="muted" nowrap>
                  {date(p.paidAt)}
                </Td>
                <Td>
                  <div className="font-medium">{p.studentName}</div>
                  <div className="mt-0.5 text-xs text-muted">{p.batchName}</div>
                </Td>
                <Td nowrap>{money(p.amount)}</Td>
                <Td v="muted">{METHOD_LABEL[p.method] ?? p.method}</Td>
                <Td v="mono">{p.reference ?? '—'}</Td>
                <Td v="muted">{p.recordedBy ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </AppShell>
  )
}

function RecordPayment({ rows, chosen, onChoose, onSaved }: { rows: FeeRow[]; chosen: FeeRow | undefined; onChoose: (id: string) => void; onSaved: (msg: string) => void }) {
  const act = useAction()
  const [amount, setAmount] = useState(String(chosen?.feeBalance ?? ''))
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  return (
    <>
      <ErrorNote error={act.error} />
      <Field label="Student">
        <Select value={chosen?.enrollmentId} onChange={(e) => onChoose(e.target.value)}>
          {rows.map((r) => (
            <option key={r.enrollmentId} value={r.enrollmentId}>
              {r.studentName} · {r.batchName} · owes {money(r.feeBalance)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Amount (Rs)">
        <Input type="number" min={1} max={chosen?.feeBalance} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="Method">
        <Select value={method} onChange={(e) => setMethod(e.target.value)}>
          {Object.entries(METHOD_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Reference" optional>
        <Input placeholder="Receipt or transaction no." value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
      <Button
        type="submit"
        variant="primary"
        disabled={act.busy || !chosen || !(Number(amount) > 0)}
        onClick={async (e) => {
          e.preventDefault()
          if (!chosen) return
          const r = await act.run(() =>
            api('~/fees/payments', { body: { enrollmentId: chosen.enrollmentId, amount: Number(amount), method, reference: reference || null } }),
          )
          if (r) onSaved(`Saved ${money(Number(amount))} from ${chosen.studentName}.`)
        }}
      >
        {act.busy ? 'Saving…' : 'Save payment'}
      </Button>
    </>
  )
}

/* ============ Programs & batches ============ */

export function ProgramsBatches() {
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<'active' | 'upcoming' | 'completed'>('active')
  const [q, setQ] = useState('')
  const panel = params.get('new')
  const programs = useApi<List<Program>>('~/programs')
  const batches = useApi<List<Batch>>('~/batches')
  const act = useAction()
  const nav = useNavigate()
  const close = () => setParams({})

  const all = batches.data?.data ?? []
  const count = (s: string) => all.filter((b) => b.status === s).length
  const rows = all.filter((b) => b.status === tab && (!q || `${b.name} ${b.programName}`.toLowerCase().includes(q.toLowerCase())))

  return (
    <AppShell role="owner">
      <PageHeader
        eyebrow="Academy"
        title="Programs & batches"
        actions={
          <>
            <Button onClick={() => setParams({ new: 'program' })}>New program</Button>
            <Button variant="primary" onClick={() => setParams({ new: 'batch' })}>
              New batch
            </Button>
          </>
        }
      />
      <ErrorNote error={act.error} />
      {panel === 'program' && (
        <Panel title="New program" onClose={close}>
          <form
            className="grid grid-cols-1 gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const r = await act.run(() =>
                api('~/programs', {
                  body: {
                    name: f.get('name'),
                    description: f.get('description') || null,
                    durationWeeks: f.get('weeks') ? Number(f.get('weeks')) : null,
                    defaultFee: f.get('fee') ? Number(f.get('fee')) : 0,
                  },
                }),
              )
              if (r) {
                close()
                programs.reload()
              }
            }}
          >
            <Field label="Program name" className="sm:col-span-2">
              <Input name="name" placeholder="e.g. MERN Stack Development" required />
            </Field>
            <Field label="Description" optional className="sm:col-span-2">
              <Textarea name="description" rows={3} />
            </Field>
            <Field label="Duration (weeks)">
              <Input name="weeks" type="number" min={1} />
            </Field>
            <Field label="Default fee (Rs)">
              <Input name="fee" type="number" min={0} />
            </Field>
            <Button type="submit" variant="primary" className="self-start" disabled={act.busy}>
              Create program
            </Button>
          </form>
        </Panel>
      )}
      {panel === 'batch' && (
        <Panel title="New batch" onClose={close}>
          {programs.data?.data.length === 0 ? (
            <p className="m-0 text-sm text-muted">
              Create a program first. <TextButton onClick={() => setParams({ new: 'program' })}>New program</TextButton>
            </p>
          ) : (
            <form
              className="grid grid-cols-1 gap-4 sm:grid-cols-2"
              onSubmit={async (e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                const r = await act.run(() =>
                  api<Batch>('~/batches', {
                    body: {
                      programId: f.get('programId'),
                      name: f.get('name'),
                      startDate: f.get('startDate') || null,
                      endDate: f.get('endDate') || null,
                      schedule: f.get('schedule') || null,
                      capacity: f.get('capacity') ? Number(f.get('capacity')) : null,
                      status: f.get('status'),
                    },
                  }),
                )
                if (r) nav(`/owner/batches/${r.id}`)
              }}
            >
              <Field label="Program">
                <Select name="programId" required>
                  {programs.data?.data.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Batch name">
                <Input name="name" placeholder="e.g. Batch 15" required />
              </Field>
              <Field label="Starts">
                <Input name="startDate" type="date" />
              </Field>
              <Field label="Ends">
                <Input name="endDate" type="date" />
              </Field>
              <Field label="Schedule" optional>
                <Input name="schedule" placeholder="Mon · Wed · Fri, 7 PM" />
              </Field>
              <Field label="Seats" optional>
                <Input name="capacity" type="number" min={1} />
              </Field>
              <Field label="Status">
                <Select name="status" defaultValue="upcoming">
                  <option value="upcoming">Upcoming</option>
                  <option value="active">Running</option>
                </Select>
              </Field>
              <div className="flex items-end">
                <Button type="submit" variant="primary" disabled={act.busy}>
                  Create batch
                </Button>
              </div>
            </form>
          )}
        </Panel>
      )}
      <section className="flex flex-col gap-3">
        <H2>Programs</H2>
        {programs.data?.data.length === 0 && <EmptyCard title="No programs yet">A program is a course you teach, like “MERN Stack”. Batches are groups of students taking it.</EmptyCard>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
          {programs.data?.data.map((p) => (
            <Card as="div" key={p.id} className="flex flex-col gap-2.5 p-5">
              <div className="font-serif text-lg font-semibold">{p.name}</div>
              <div className="text-sm leading-normal text-muted">{p.description ?? 'No description'}</div>
              <div className="mt-auto flex gap-4 border-t border-line-soft pt-2.5 text-[13px] text-muted">
                {p.durationWeeks && <span>{p.durationWeeks} weeks</span>}
                <span>
                  {p.batchCount} batch{p.batchCount === 1 ? '' : 'es'}
                </span>
                <span>{money(p.defaultFee)}</span>
              </div>
            </Card>
          ))}
        </div>
      </section>
      <Card className="overflow-hidden">
        <CardToolbar>
          <Segmented
            label="Batch status"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'active', label: `Running · ${count('active')}` },
              { id: 'upcoming', label: `Upcoming · ${count('upcoming')}` },
              { id: 'completed', label: `Completed · ${count('completed')}` },
            ]}
          />
          <SearchInput label="Search batches" className="flex-[0_1_280px]" value={q} onChange={(e) => setQ(e.target.value)} />
        </CardToolbar>
        <Table>
          <thead>
            <tr>
              <Th>Batch</Th>
              <Th>Dates</Th>
              <Th>Students</Th>
              <Th>Instructor</Th>
              <Th>Progress</Th>
              <Th>Next class</Th>
            </tr>
          </thead>
          <tbody>
            {!batches.data && <EmptyRow cols={6}>Loading…</EmptyRow>}
            {batches.data && rows.length === 0 && <EmptyRow cols={6}>No batches here.</EmptyRow>}
            {rows.map((b) => {
              const w = batchWeek(b.startDate, b.endDate)
              return (
                <tr key={b.id}>
                  <Td>
                    <Link to={`/owner/batches/${b.id}`} className="font-medium no-underline">
                      {b.name}
                    </Link>
                    <div className="mt-0.5 text-[13px] text-muted">{b.programName}</div>
                  </Td>
                  <Td v="muted" nowrap>
                    {shortDate(b.startDate)} – {shortDate(b.endDate)}
                  </Td>
                  <Td>
                    {b.studentCount}
                    {b.capacity ? ` / ${b.capacity}` : ''}
                  </Td>
                  <Td>{instructorOf(b)}</Td>
                  <Td className="min-w-[120px]">
                    {w?.total ? (
                      <>
                        <div className="mb-1.5 text-[13px] text-muted">
                          Week {w.week} / {w.total}
                        </div>
                        <Progress value={Math.round((w.week / w.total) * 100)} />
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                  <Td v="muted" nowrap>
                    {b.nextSessionAt ? dateTime(b.nextSessionAt) : '—'}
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

/* ============ Batch detail ============ */

type Cert = { id: string; code: string; issuedAt: string; revokedAt: string | null; enrollmentId: string; studentName: string }

export function BatchDetail() {
  const { batchId = '' } = useParams()
  const [tab, setTab] = useState('students')
  const [q, setQ] = useState('')
  const batch = useApi<Batch>(`~/batches/${batchId}`)
  const roster = useApi<List<Enrollment>>(`~/batches/${batchId}/roster`)
  const sessions = useApi<List<Session>>(tab === 'sessions' ? `~/batches/${batchId}/sessions` : null)
  const assignments = useApi<List<Assignment>>(tab === 'assignments' ? `~/assignments?batchId=${batchId}` : null)
  const certs = useApi<List<Cert>>(tab === 'certificates' ? '~/certificates' : null)
  const act = useAction()

  const b = batch.data
  const ens = roster.data?.data ?? []
  const risky = ens.filter((e) => e.status === 'active' && atRisk(e))
  const shown = ens.filter((e) => !q || e.studentName.toLowerCase().includes(q.toLowerCase()))

  if (batch.error)
    return (
      <AppShell role="owner">
        <ErrorNote error={batch.error} />
      </AppShell>
    )
  if (!b)
    return (
      <AppShell role="owner">
        <Loading />
      </AppShell>
    )

  return (
    <AppShell role="owner">
      <div className="flex flex-col gap-4">
        <PageHeader
          breadcrumb={[{ label: 'Programs & batches', to: '/owner/batches' }, { label: b.programName }]}
          title={`${b.programName} · ${b.name}`}
          meta={
            <>
              <Badge tone={b.status === 'active' ? 'ok' : b.status === 'upcoming' ? 'info' : 'neutral'}>{b.status === 'active' ? 'Running' : b.status[0].toUpperCase() + b.status.slice(1)}</Badge>
              <span>
                {date(b.startDate)} – {date(b.endDate)}
              </span>
              {b.schedule && <span>{b.schedule}</span>}
              <span>Instructor: {instructorOf(b)}</span>
            </>
          }
          actions={
            <ButtonLink to="/owner/students" variant="primary">
              Add students
            </ButtonLink>
          }
        />
        <UnderlineTabs
          label="Batch sections"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'students', label: `Students · ${b.studentCount}` },
            { id: 'sessions', label: `Classes · ${b.stats?.sessionsTotal ?? 0}` },
            { id: 'assignments', label: `Assignments · ${b.stats?.assignmentsPublished ?? 0}` },
            { id: 'certificates', label: 'Certificates' },
            { id: 'settings', label: 'Settings' },
          ]}
        />
      </div>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
        <Stat size="md" className="p-[18px]!" label="Attendance" value={pct(b.stats?.attendanceRate)} />
        <Stat size="md" className="p-[18px]!" label="Classes held" value={`${b.stats?.sessionsHeld ?? 0} / ${b.stats?.sessionsTotal ?? 0}`} />
        <Stat size="md" className="p-[18px]!" label="Awaiting review" value={b.stats?.reviewsPending ?? 0} />
        <Stat size="md" className="p-[18px]!" label="At risk" value={risky.length} valueClass={risky.length ? 'text-bad' : undefined} />
      </div>

      {tab === 'students' && (
        <Card className="overflow-hidden">
          <CardToolbar>
            <div className="flex flex-wrap gap-2">
              <Badge tone="info">All · {ens.length}</Badge>
              <Badge>At risk · {risky.length}</Badge>
              <Badge>Paused · {ens.filter((e) => e.status === 'paused').length}</Badge>
            </div>
            <SearchInput label="Search students" className="flex-[0_1_280px]" value={q} onChange={(e) => setQ(e.target.value)} />
          </CardToolbar>
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Attendance</Th>
                <Th>Approved</Th>
                <Th>Lessons</Th>
                <Th>Fees</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {roster.data && shown.length === 0 && <EmptyRow cols={6}>No students in this batch yet.</EmptyRow>}
              {shown.map((e) => (
                <tr key={e.enrollmentId}>
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={e.studentName} size="sm" />
                      <span className="flex flex-col">
                        <span className="font-medium">{e.studentName}</span>
                        <span className="text-xs text-muted">{e.studentEmail}</span>
                      </span>
                    </div>
                  </Td>
                  <Td>{pct(e.attendanceRate)}</Td>
                  <Td>
                    {e.assignmentsApproved} / {e.assignmentsTotal}
                  </Td>
                  <Td>{pct(e.lessonProgress)}</Td>
                  <Td>{e.feeStatus && <Badge tone={FEE[e.feeStatus].tone}>{FEE[e.feeStatus].label}</Badge>}</Td>
                  <Td>
                    <Badge tone={e.status === 'active' && atRisk(e) ? 'bad' : ENROLL[e.status].tone}>{e.status === 'active' && atRisk(e) ? 'At risk' : ENROLL[e.status].label}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {tab === 'sessions' && (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Class</Th>
                <Th>When</Th>
                <Th>Present</Th>
                <Th>Late</Th>
                <Th>Absent</Th>
              </tr>
            </thead>
            <tbody>
              {sessions.data?.data.length === 0 && <EmptyRow cols={5}>No classes scheduled. Instructors schedule them from Class &amp; attendance.</EmptyRow>}
              {sessions.data?.data.map((s) => (
                <tr key={s.id}>
                  <Td v="strong">{s.title}</Td>
                  <Td v="muted" nowrap>
                    {dateTime(s.startsAt)}
                  </Td>
                  <Td>{s.marked ? s.present : '—'}</Td>
                  <Td>{s.marked ? s.late : '—'}</Td>
                  <Td>{s.marked ? s.absent : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {tab === 'assignments' && (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Assignment</Th>
                <Th>Due</Th>
                <Th>Submitted</Th>
                <Th>Approved</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {assignments.data?.data.length === 0 && <EmptyRow cols={5}>No assignments yet.</EmptyRow>}
              {assignments.data?.data.map((a) => (
                <tr key={a.id}>
                  <Td v="strong">{a.title}</Td>
                  <Td v="muted">{shortDate(a.dueAt)}</Td>
                  <Td>
                    {a.submittedCount} / {a.studentCount}
                  </Td>
                  <Td>{a.approvedCount}</Td>
                  <Td>
                    <Badge tone={a.status === 'published' ? 'ok' : a.status === 'draft' ? 'warn' : 'neutral'}>{a.status === 'published' ? 'Open' : a.status[0].toUpperCase() + a.status.slice(1)}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {tab === 'certificates' && (
        <Card className="overflow-hidden">
          <div className="px-5 pt-5 pb-3">
            <H2>Certificates</H2>
            <p className="m-0 mt-1 text-[13px] text-muted">Issue a certificate when a student has all assignments approved. Issuing marks the enrollment completed.</p>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Approved</Th>
                <Th>Attendance</Th>
                <Th>Certificate</Th>
              </tr>
            </thead>
            <tbody>
              {ens.map((e) => {
                const c = certs.data?.data.find((x) => x.enrollmentId === e.enrollmentId && !x.revokedAt)
                const ready = e.assignmentsTotal > 0 && e.assignmentsApproved >= e.assignmentsTotal
                return (
                  <tr key={e.enrollmentId}>
                    <Td v="strong">{e.studentName}</Td>
                    <Td>
                      {e.assignmentsApproved} / {e.assignmentsTotal}
                    </Td>
                    <Td>{pct(e.attendanceRate)}</Td>
                    <Td>
                      {c ? (
                        <Link to={`/verify/${c.code}`} className="font-mono text-[13px] no-underline">
                          {c.code}
                        </Link>
                      ) : (
                        <Button
                          size="sm"
                          variant={ready ? 'primary' : 'secondary'}
                          disabled={act.busy}
                          onClick={async () => {
                            const force = !ready
                            if (force && !confirm(`${e.studentName} has ${e.assignmentsApproved}/${e.assignmentsTotal} assignments approved. Issue anyway?`)) return
                            if (await act.run(() => api('~/certificates', { body: { enrollmentId: e.enrollmentId, force } }))) {
                              certs.reload()
                              roster.reload()
                            }
                          }}
                        >
                          Issue certificate
                        </Button>
                      )}
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        </Card>
      )}

      {tab === 'settings' && <BatchSettings batch={b} onSaved={() => batch.reload()} />}
    </AppShell>
  )
}

function BatchSettings({ batch, onSaved }: { batch: Batch; onSaved: () => void }) {
  const act = useAction()
  const members = useApi<List<Member>>('~/members')
  const [saved, setSaved] = useState(false)
  const staffable = (members.data?.data ?? []).filter((m) => m.role !== 'student' && !batch.staff.some((s) => s.userId === m.id))
  const nav = useNavigate()
  return (
    <div className="flex flex-wrap items-start gap-6">
      <Card as="form" className="flex min-w-0 flex-[2_1_420px] flex-col gap-4 p-6">
        <H2>Batch details</H2>
        <ErrorNote error={act.error} />
        {saved && <Notice tone="ok">Saved.</Notice>}
        <BatchForm batch={batch} busy={act.busy} onSubmit={async (body) => {
          setSaved(false)
          if (await act.run(() => api(`~/batches/${batch.id}`, { method: 'PATCH', body }))) {
            setSaved(true)
            onSaved()
          }
        }} />
        <Button
          variant="danger"
          className="self-start"
          onClick={async () => {
            if (!confirm(`Delete ${batch.name}? This removes its classes, attendance and assignments.`)) return
            if (await act.run(() => api(`~/batches/${batch.id}`, { method: 'DELETE' }))) nav('/owner/batches')
          }}
        >
          Delete batch
        </Button>
      </Card>
      <Card className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 p-6">
        <H2 size="sm">Instructors &amp; mentors</H2>
        {batch.staff.length === 0 && <p className="m-0 text-sm text-muted">No one assigned yet.</p>}
        {batch.staff.map((s) => (
          <div key={s.userId} className="flex items-center justify-between gap-2 border-t border-line-soft py-2.5 text-sm">
            <span>
              {s.name} <Badge tone={ROLE_TONE[s.role]}>{ROLE_LABEL[s.role]}</Badge>
            </span>
            <TextButton
              className="text-bad!"
              onClick={async () => {
                if (await act.run(() => api(`~/batches/${batch.id}/staff/${s.userId}`, { method: 'DELETE' }))) onSaved()
              }}
            >
              Remove
            </TextButton>
          </div>
        ))}
        {staffable.length > 0 && (
          <form
            className="flex flex-wrap items-end gap-2 border-t border-line-soft pt-3"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              await act.run(() => api(`~/batches/${batch.id}/staff/${f.get('userId')}`, { method: 'PUT', body: { role: f.get('role') } }))
              onSaved()
            }}
          >
            <Field label="Person" className="flex-[1_1_160px]">
              <Select name="userId" compact>
                {staffable.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="As" className="flex-[0_1_130px]">
              <Select name="role" compact>
                <option value="instructor">Instructor</option>
                <option value="mentor">Mentor</option>
              </Select>
            </Field>
            <Button type="submit" size="sm">
              Assign
            </Button>
          </form>
        )}
        <p className="m-0 text-[13px] text-muted">
          Need someone new? <TextLink to="/owner/people">Invite them</TextLink>.
        </p>
      </Card>
    </div>
  )
}

function BatchForm({ batch, busy, onSubmit }: { batch: Batch; busy: boolean; onSubmit: (body: Record<string, unknown>) => void }) {
  const [v, setV] = useState({
    name: batch.name,
    startDate: batch.startDate ?? '',
    endDate: batch.endDate ?? '',
    schedule: batch.schedule ?? '',
    capacity: batch.capacity ? String(batch.capacity) : '',
    status: batch.status,
  })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name">
          <Input value={v.name} onChange={set('name')} />
        </Field>
        <Field label="Status">
          <Select value={v.status} onChange={set('status')}>
            <option value="upcoming">Upcoming</option>
            <option value="active">Running</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </Select>
        </Field>
        <Field label="Starts">
          <Input type="date" value={v.startDate} onChange={set('startDate')} />
        </Field>
        <Field label="Ends">
          <Input type="date" value={v.endDate} onChange={set('endDate')} />
        </Field>
        <Field label="Schedule">
          <Input value={v.schedule} onChange={set('schedule')} />
        </Field>
        <Field label="Seats">
          <Input type="number" min={1} value={v.capacity} onChange={set('capacity')} />
        </Field>
      </div>
      <Button
        type="submit"
        variant="primary"
        className="self-start"
        disabled={busy}
        onClick={(e) => {
          e.preventDefault()
          onSubmit({
            name: v.name,
            status: v.status,
            startDate: v.startDate || null,
            endDate: v.endDate || null,
            schedule: v.schedule || null,
            capacity: v.capacity ? Number(v.capacity) : null,
          })
        }}
      >
        Save changes
      </Button>
    </>
  )
}

/* ============ People & invites ============ */

export function PeopleInvites() {
  const { current } = useSession()
  const [tab, setTab] = useState<'staff' | 'students' | 'pending'>('staff')
  const [q, setQ] = useState('')
  const [emails, setEmails] = useState('')
  const [role, setRole] = useState('student')
  const [batchId, setBatchId] = useState('')
  const [sent, setSent] = useState<Invite[]>([])
  const members = useApi<List<Member>>('~/members')
  const invites = useApi<List<Invite>>('~/invites')
  const batches = useApi<List<Batch>>('~/batches')
  const act = useAction()

  const all = members.data?.data ?? []
  const staff = all.filter((m) => m.role !== 'student')
  const students = all.filter((m) => m.role === 'student')
  const pending = (invites.data?.data ?? []).filter((i) => i.status !== 'accepted')
  const list = (tab === 'staff' ? staff : students).filter((m) => !q || `${m.name} ${m.email}`.toLowerCase().includes(q.toLowerCase()))
  const parsed = emails.split(/[\s,;]+/).filter((e) => /@/.test(e))
  const liveBatches = (batches.data?.data ?? []).filter((b) => b.status === 'active' || b.status === 'upcoming')
  const batchName = (id: string) => batches.data?.data.find((b) => b.id === id)?.name ?? ''

  useEffect(() => {
    if (!batchId && liveBatches[0]) setBatchId(liveBatches[0].id)
  }, [batchId, liveBatches])

  return (
    <AppShell role="owner">
      <PageHeader
        eyebrow="Academy"
        title="People & invites"
        actions={
          <span className="text-sm text-muted">
            {students.length} students · {staff.filter((m) => m.role === 'instructor').length} instructors · {staff.filter((m) => m.role === 'mentor').length} mentors
          </span>
        }
      />
      <Card className="flex flex-col gap-5 p-6">
        <div>
          <H2>Invite people</H2>
          <p className="m-0 mt-1 text-sm text-muted">Each person gets a link to join. Students are added to the batch you pick; instructors and mentors are assigned to it.</p>
        </div>
        <ErrorNote error={act.error} />
        <div className="flex flex-wrap items-start gap-4">
          <Field label="Email addresses" className="flex-[2_1_320px]">
            <Textarea rows={4} placeholder="One per line, or separated by commas" value={emails} onChange={(e) => setEmails(e.target.value)} />
          </Field>
          <div className="flex flex-[1_1_220px] flex-col gap-4">
            <Field label="Role">
              <Select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="student">Student</option>
                <option value="mentor">Mentor</option>
                <option value="instructor">Instructor</option>
                {current?.role === 'owner' && <option value="admin">Admin</option>}
              </Select>
            </Field>
            {role !== 'admin' && (
              <Field label="Batch">
                <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                  {role !== 'student' && <option value="">No batch</option>}
                  {liveBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.programName} · {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4">
          <span className="text-sm text-muted">There’s no email sender yet — copy each link below and send it yourself.</span>
          <Button
            variant="primary"
            disabled={!parsed.length || act.busy || (role === 'student' && !batchId)}
            onClick={async () => {
              const r = await act.run(() => api<List<Invite>>('~/invites', { body: { emails: parsed, role, batchId: role === 'admin' ? undefined : batchId || undefined } }))
              if (r) {
                setSent(r.data)
                setEmails('')
                invites.reload()
              }
            }}
          >
            {act.busy ? 'Creating…' : `Create ${parsed.length || ''} invite${parsed.length === 1 ? '' : 's'}`}
          </Button>
        </div>
        {sent.length > 0 && (
          <div className="flex flex-col gap-2 rounded-lg border border-ok/30 bg-ok-soft p-4">
            <div className="text-sm font-semibold text-ok">Invite links ready</div>
            {sent.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{i.email}</span>
                <code className="min-w-0 flex-1 truncate rounded-md bg-surface px-2 py-1 text-[12px]">{i.acceptUrl}</code>
                <CopyButton text={i.acceptUrl ?? ''} />
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card className="overflow-hidden">
        <CardToolbar>
          <Segmented
            label="Member type"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'staff', label: `Staff · ${staff.length}` },
              { id: 'students', label: `Students · ${students.length}` },
              { id: 'pending', label: `Pending invites · ${pending.length}` },
            ]}
          />
          {tab !== 'pending' && <SearchInput label="Search by name or email" className="flex-[0_1_280px]" value={q} onChange={(e) => setQ(e.target.value)} />}
        </CardToolbar>
        {tab === 'pending' ? (
          <Table>
            <thead>
              <tr>
                <Th>Email</Th>
                <Th>Role</Th>
                <Th>Batch</Th>
                <Th>Expires</Th>
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {pending.length === 0 && <EmptyRow cols={5}>No pending invites.</EmptyRow>}
              {pending.map((i) => (
                <tr key={i.id}>
                  <Td v="strong">{i.email}</Td>
                  <Td>
                    <Badge tone={ROLE_TONE[i.role]}>{ROLE_LABEL[i.role]}</Badge>
                  </Td>
                  <Td v="muted">{i.batchId ? batchName(i.batchId) : '—'}</Td>
                  <Td v="muted">{i.status === 'expired' ? <Badge tone="bad">Expired</Badge> : date(i.expiresAt)}</Td>
                  <Td v="right" nowrap>
                    <span className="inline-flex gap-4">
                      {i.acceptUrl && i.status === 'pending' && <CopyButton text={i.acceptUrl} label="Copy link" />}
                      <TextButton onClick={async () => (await act.run(() => api(`~/invites/${i.id}/resend`, { body: {} }))) && invites.reload()}>
                        {i.status === 'expired' ? 'Renew' : 'New link'}
                      </TextButton>
                      <TextButton className="text-bad!" onClick={async () => (await act.run(() => api(`~/invites/${i.id}`, { method: 'DELETE' }))) && invites.reload()}>
                        Revoke
                      </TextButton>
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th>Role</Th>
                <Th>Batches</Th>
                <Th>Joined</Th>
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {members.data && list.length === 0 && <EmptyRow cols={6}>No one here yet.</EmptyRow>}
              {list.map((m) => (
                <tr key={m.id}>
                  <Td v="strong">
                    {m.name}
                    {!m.activated && <span className="ml-2 text-xs font-normal text-muted">(invite pending)</span>}
                  </Td>
                  <Td v="muted">{m.email}</Td>
                  <Td>
                    {m.role === 'owner' || m.role === 'student' ? (
                      <Badge tone={ROLE_TONE[m.role]}>{ROLE_LABEL[m.role]}</Badge>
                    ) : (
                      <select
                        aria-label={`Role for ${m.name}`}
                        value={m.role}
                        onChange={async (e) => (await act.run(() => api(`~/members/${m.id}`, { method: 'PATCH', body: { role: e.target.value } }))) && members.reload()}
                        className="h-8 rounded-md border border-field bg-surface px-2 text-[13px]"
                      >
                        {current?.role === 'owner' && <option value="admin">Admin</option>}
                        <option value="instructor">Instructor</option>
                        <option value="mentor">Mentor</option>
                      </select>
                    )}
                  </Td>
                  <Td v="muted">{m.role === 'owner' || m.role === 'admin' ? 'All' : m.batches.map((b) => batchName(b.batchId)).join(', ') || '—'}</Td>
                  <Td v="muted">{date(m.joinedAt)}</Td>
                  <Td v="right">
                    {m.role !== 'owner' && (
                      <TextButton
                        className="text-bad!"
                        onClick={async () => {
                          if (!confirm(`Remove ${m.name} from the academy?`)) return
                          if (await act.run(() => api(`~/members/${m.id}`, { method: 'DELETE' }))) members.reload()
                        }}
                      >
                        Remove
                      </TextButton>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </AppShell>
  )
}

/* ============ Plan & billing ============ */

type Invoice = { id: string; number: string | null; date: string; description: string | null; amount: number; currency: string; status: string; hostedUrl: string | null; pdfUrl: string | null }

export function PlanBilling() {
  const { current, refresh } = useSession()
  const [params, setParams] = useSearchParams()
  const [interval, setBillingInterval] = useState<'month' | 'year'>('month')
  const billing = useApi<Billing>('~/billing')
  const invoices = useApi<List<Invoice>>(billing.data?.stripeConfigured && billing.data.hasPaymentMethod ? '~/billing/invoices' : null)
  const act = useAction()
  const isOwner = current?.role === 'owner'
  const checkout = params.get('checkout')
  const sessionId = params.get('session_id')

  // Back from Stripe Checkout: pull the new subscription right away (works even before the webhook arrives).
  useEffect(() => {
    if (checkout === 'success' && sessionId) {
      void act.run(async () => {
        const b = await api<Billing>('~/billing/sync', { body: { sessionId } })
        billing.setData(b)
        await refresh()
        setParams({ checkout: 'done' }, { replace: true })
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkout, sessionId])

  useEffect(() => {
    if (billing.data?.interval) setBillingInterval(billing.data.interval)
  }, [billing.data?.interval])

  const choose = async (plan: string) => {
    const b = billing.data!
    const subscribed = b.subscribedPlan !== 'free' && b.status !== 'canceled' && b.status !== 'none' && b.status !== 'local_trial'
    if (!subscribed) {
      if (plan === 'free') return
      const r = await act.run(() => api<{ url: string }>('~/billing/checkout', { body: { plan, interval } }))
      if (r?.url) window.location.href = r.url
      return
    }
    if (plan === 'free' && !confirm('Cancel your subscription at the end of this billing period?')) return
    const r = await act.run(() => api<Billing>('~/billing/change-plan', { body: { plan, interval } }))
    if (r) {
      billing.setData(r)
      await refresh()
    }
  }

  return (
    <AppShell role="owner">
      <PageHeader eyebrow="Academy" title="Plan & billing" />
      {checkout === 'done' && <Notice tone="ok">Thanks! Your subscription is active and the new features are unlocked.</Notice>}
      {checkout === 'cancelled' && <Notice tone="warn">Checkout was cancelled — nothing was charged.</Notice>}
      <ErrorNote error={act.error} />
      <Async {...billing}>
        {(b) => {
          const current = b.plans.find((p) => p.id === b.plan)!
          const order = ['free', 'starter', 'growth', 'academy']
          const usagePct = Math.min(100, Math.round((b.usage.activeStudents / b.usage.maxStudents) * 100))
          return (
            <>
              {!b.stripeConfigured && (
                <Notice tone="warn">
                  Online payments aren’t set up on the server yet. Add <code>STRIPE_SECRET_KEY</code> to <code>server/.env</code> (see server/README.md) to enable upgrades.
                </Notice>
              )}
              {b.status === 'past_due' && <Notice tone="warn">Your last payment failed. Stripe will retry — update your card to keep your plan.</Notice>}
              <Card className="flex flex-wrap items-center gap-8 p-6">
                <div className="flex flex-[1_1_260px] flex-col gap-2">
                  <div className="flex items-center gap-2.5">
                    <H2>{b.planName}</H2>
                    {b.interval && <Badge tone="info">{b.interval === 'year' ? 'Annual' : 'Monthly'}</Badge>}
                    {b.status === 'local_trial' && <Badge tone="info">Trial</Badge>}
                  </div>
                  <div className="text-sm text-muted">
                    {b.plan === 'free'
                      ? 'Free forever for small academies.'
                      : b.status === 'local_trial'
                        ? `Trial ends ${date(b.trialEndsAt)}`
                        : `${usd(b.interval === 'year' ? current.prices.year : current.prices.month)} per ${b.interval ?? 'month'} · ${b.cancelAtPeriodEnd ? 'ends' : 'renews'} ${date(b.currentPeriodEnd, { month: 'long', day: 'numeric', year: 'numeric' })}`}
                  </div>
                  {isOwner && b.stripeConfigured && (
                    <div className="mt-2 flex flex-wrap gap-2.5">
                      {b.cancelAtPeriodEnd && (
                        <Button variant="primary" disabled={act.busy} onClick={async () => { const r = await act.run(() => api<Billing>('~/billing/resume', { body: {} })); if (r) billing.setData(r) }}>
                          Keep my plan
                        </Button>
                      )}
                      {b.plan !== 'free' && b.interval === 'month' && !b.cancelAtPeriodEnd && (
                        <Button variant="primary" disabled={act.busy} onClick={() => { setBillingInterval('year'); void act.run(async () => { const r = await api<Billing>('~/billing/change-plan', { body: { plan: b.plan, interval: 'year' } }); billing.setData(r) }) }}>
                          Switch to annual · 2 months free
                        </Button>
                      )}
                      {b.hasPaymentMethod && (
                        <Button disabled={act.busy} onClick={async () => { const r = await act.run(() => api<{ url: string }>('~/billing/portal', { body: {} })); if (r?.url) window.location.href = r.url }}>
                          Update payment method
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-[1_1_280px] flex-col gap-2.5">
                  <div className="flex justify-between text-sm">
                    <span>Active students</span>
                    <span className="font-semibold">
                      {b.usage.activeStudents} of {b.usage.maxStudents.toLocaleString()}
                    </span>
                  </div>
                  <Progress value={usagePct} className="h-2" />
                  <div className="flex justify-between text-sm">
                    <span>Running batches</span>
                    <span className="font-semibold">
                      {b.usage.liveBatches} of {b.usage.maxBatches ?? 'unlimited'}
                    </span>
                  </div>
                  <p className="m-0 text-[13px] text-muted">Only students in a running or upcoming batch count. Alumni are free.</p>
                </div>
              </Card>
              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <H2>Compare plans</H2>
                  <Segmented
                    label="Billing period"
                    value={interval}
                    onChange={setBillingInterval}
                    options={[
                      { id: 'month', label: 'Monthly' },
                      { id: 'year', label: 'Annual · 2 months free' },
                    ]}
                  />
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
                  {b.plans.map((p) => {
                    const isCurrent = p.id === b.plan && (p.id === 'free' || b.interval === interval || b.status === 'local_trial')
                    const up = order.indexOf(p.id) > order.indexOf(b.plan)
                    const price = interval === 'year' ? p.prices.year : p.prices.month
                    return (
                      <div
                        key={p.id}
                        className={cn('flex flex-col gap-3.5 rounded-[10px] bg-surface p-[22px]', p.id === b.plan ? 'border-2 border-brand' : 'border border-line')}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-serif text-[19px] font-semibold">{p.name}</span>
                          {p.id === b.plan && <Badge tone="info">Current</Badge>}
                        </div>
                        <div>
                          <span className="font-serif text-[30px] leading-[1.1] font-semibold">{usd(price)}</span>
                          <span className="text-sm text-muted"> / {interval}</span>
                        </div>
                        <div className="text-sm font-medium">
                          Up to {p.limits.students.toLocaleString()} students{p.limits.batches ? `, ${p.limits.batches} batch` : ''}
                        </div>
                        <div className="text-sm leading-[1.55] text-muted">{p.summary}</div>
                        {isOwner ? (
                          <Button
                            variant={up ? 'primary' : 'secondary'}
                            className="mt-auto"
                            disabled={isCurrent || act.busy || (!b.stripeConfigured && p.id !== 'free')}
                            onClick={() => choose(p.id)}
                          >
                            {isCurrent ? 'Current plan' : p.id === b.plan ? `Switch to ${interval === 'year' ? 'annual' : 'monthly'}` : up ? 'Upgrade' : p.id === 'free' ? 'Downgrade to Free' : 'Downgrade'}
                          </Button>
                        ) : (
                          <span className="mt-auto text-[13px] text-muted">Only the owner can change plans.</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
              <Card className="flex flex-col gap-3 p-6">
                <H2 size="sm">What your plan includes</H2>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-6 gap-y-2">
                  {b.features.map((f) => (
                    <div key={f.id} className={cn('flex items-center gap-2 text-sm', !f.enabled && 'text-muted')}>
                      <span className={cn('inline-flex size-5 items-center justify-center rounded-full text-xs', f.enabled ? 'bg-ok-soft text-ok' : 'bg-chip text-faint')}>{f.enabled ? '✓' : '–'}</span>
                      {f.label}
                    </div>
                  ))}
                </div>
              </Card>
              {b.hasPaymentMethod && b.stripeConfigured && (
                <Card className="overflow-hidden">
                  <div className="px-5 pt-5 pb-3">
                    <H2>Invoices</H2>
                  </div>
                  <Table>
                    <thead>
                      <tr>
                        <Th>Date</Th>
                        <Th>Description</Th>
                        <Th>Amount</Th>
                        <Th>Status</Th>
                        <Th>
                          <span className="sr-only">Download</span>
                        </Th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.data?.data.length === 0 && <EmptyRow cols={5}>No invoices yet.</EmptyRow>}
                      {invoices.data?.data.map((i) => (
                        <tr key={i.id}>
                          <Td>{date(i.date)}</Td>
                          <Td v="muted">{i.description ?? i.number}</Td>
                          <Td>{usd(i.amount)}</Td>
                          <Td>
                            <Badge tone={i.status === 'paid' ? 'ok' : i.status === 'open' ? 'warn' : 'neutral'}>{i.status}</Badge>
                          </Td>
                          <Td v="right">
                            {i.pdfUrl && (
                              <a href={i.pdfUrl} target="_blank" rel="noreferrer" className="font-medium no-underline">
                                PDF
                              </a>
                            )}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </Card>
              )}
            </>
          )
        }}
      </Async>
    </AppShell>
  )
}

/* ============ Academy settings (branding, domain, integrations, API keys) ============ */

type ApiKey = { id: string; name: string; prefix: string; lastUsedAt: string | null; createdAt: string }

function Locked({ feature, plan }: { feature: string; plan: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn-ink">
      <span>{feature} is available on the {plan} plan.</span>
      <Link to="/owner/billing" className="font-semibold text-brand no-underline">
        Upgrade →
      </Link>
    </div>
  )
}

export function OwnerSettings() {
  const { refresh } = useSession()
  const tenant = useApi<Tenant>('~')
  const keys = useApi<List<ApiKey>>('~/api-keys')
  const act = useAction()
  const [saved, setSaved] = useState<string | null>(null)
  const [newKey, setNewKey] = useState<string | null>(null)
  const has = (f: string) => !!tenant.data?.features.includes(f)

  const save = async (body: Record<string, unknown>, path = '~', method = 'PATCH', msg = 'Saved.') => {
    setSaved(null)
    if (await act.run(() => api(path, { method, body }))) {
      setSaved(msg)
      tenant.reload()
      void refresh()
    }
  }

  return (
    <AppShell role="owner">
      <PageHeader eyebrow="Academy" title="Settings" />
      <ErrorNote error={act.error} />
      {saved && <Notice tone="ok">{saved}</Notice>}
      <Async {...tenant}>
        {(t) => (
          <>
            <Card as="form" className="flex flex-col gap-4 p-6">
              <H2>Academy</H2>
              <SettingsForm
                fields={[
                  { name: 'name', label: 'Academy name', value: t.name },
                  { name: 'slug', label: 'Workspace address', value: t.slug, hint: `${t.slug}.cohortdesk.com` },
                ]}
                busy={act.busy}
                onSave={(v) => save(v)}
              />
            </Card>
            <Card as="form" className="flex flex-col gap-4 p-6">
              <div>
                <H2>Certificate branding</H2>
                <p className="m-0 mt-1 text-sm text-muted">Your logo and colour on certificates and the verification page.</p>
              </div>
              {!has('certificate_branding') && <Locked feature="Custom certificate branding" plan="Starter" />}
              <SettingsForm
                disabled={!has('certificate_branding')}
                fields={[
                  { name: 'logoUrl', label: 'Logo URL', value: t.logoUrl ?? '', placeholder: 'https://…/logo.png', type: 'url' },
                  { name: 'brandColor', label: 'Brand colour', value: t.brandColor ?? '#1F3A5F', type: 'color' },
                ]}
                busy={act.busy}
                onSave={(v) => save({ logoUrl: v.logoUrl || null, brandColor: v.brandColor || null })}
              />
            </Card>
            <Card as="form" className="flex flex-col gap-4 p-6">
              <div>
                <H2>Custom domain</H2>
                <p className="m-0 mt-1 text-sm text-muted">Serve CohortDesk from your own domain, e.g. learn.youracademy.com. Point a CNAME at cohortdesk.com.</p>
              </div>
              {!has('custom_domain') && <Locked feature="Custom domain" plan="Academy" />}
              <SettingsForm
                disabled={!has('custom_domain')}
                fields={[{ name: 'customDomain', label: 'Domain', value: t.customDomain ?? '', placeholder: 'learn.youracademy.com' }]}
                busy={act.busy}
                onSave={(v) => save({ customDomain: v.customDomain || null })}
              />
            </Card>
            <Card as="form" className="flex flex-col gap-4 p-6">
              <div>
                <H2>Discord &amp; Slack</H2>
                <p className="m-0 mt-1 text-sm text-muted">Every announcement is also posted to these channels.</p>
              </div>
              {!has('integrations') && <Locked feature="The announcements bot" plan="Growth" />}
              <SettingsForm
                disabled={!has('integrations')}
                fields={[
                  { name: 'discordWebhookUrl', label: 'Discord webhook URL', value: t.integrations?.discordWebhookUrl ?? '', placeholder: 'https://discord.com/api/webhooks/…', type: 'url' },
                  { name: 'slackWebhookUrl', label: 'Slack incoming-webhook URL', value: t.integrations?.slackWebhookUrl ?? '', placeholder: 'https://hooks.slack.com/services/…', type: 'url' },
                ]}
                busy={act.busy}
                onSave={(v) => save({ discordWebhookUrl: v.discordWebhookUrl || null, slackWebhookUrl: v.slackWebhookUrl || null }, '~/integrations', 'PUT')}
              />
            </Card>
            <Card className="flex flex-col gap-4 p-6">
              <div>
                <H2>API keys</H2>
                <p className="m-0 mt-1 text-sm text-muted">
                  Use the CohortDesk API from your own tools. Send <code>Authorization: Bearer &lt;key&gt;</code> to <code>/api/tenants/{t.id}/…</code>
                </p>
              </div>
              {!has('api_access') && <Locked feature="API access" plan="Academy" />}
              {newKey && (
                <Notice tone="ok">
                  Copy this key now — it won’t be shown again: <code className="break-all">{newKey}</code> <CopyButton text={newKey} />
                </Notice>
              )}
              {keys.data?.data.map((k) => (
                <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft py-2.5 text-sm">
                  <span>
                    <strong>{k.name}</strong> <code className="text-muted">{k.prefix}…</code>
                  </span>
                  <span className="flex items-center gap-4 text-muted">
                    Last used {ago(k.lastUsedAt)}
                    <TextButton className="text-bad!" onClick={async () => { await act.run(() => api(`~/api-keys/${k.id}`, { method: 'DELETE' })); keys.reload() }}>
                      Revoke
                    </TextButton>
                  </span>
                </div>
              ))}
              {has('api_access') && (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    const name = String(new FormData(e.currentTarget).get('name'))
                    const r = await act.run(() => api<{ key: string }>('~/api-keys', { body: { name } }))
                    if (r) {
                      setNewKey(r.key)
                      keys.reload()
                      e.currentTarget?.reset()
                    }
                  }}
                >
                  <Field label="Key name" className="flex-[0_1_280px]">
                    <Input name="name" compact placeholder="e.g. Zapier" required />
                  </Field>
                  <Button type="submit" disabled={act.busy}>
                    Create key
                  </Button>
                </form>
              )}
            </Card>
          </>
        )}
      </Async>
    </AppShell>
  )
}

function SettingsForm({
  fields,
  onSave,
  busy,
  disabled,
}: {
  fields: { name: string; label: string; value: string; hint?: string; placeholder?: string; type?: string }[]
  onSave: (v: Record<string, string>) => void
  busy: boolean
  disabled?: boolean
}) {
  const [v, setV] = useState(() => Object.fromEntries(fields.map((f) => [f.name, f.value])))
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <Field key={f.name} label={f.label} hint={f.hint}>
            <Input
              type={f.type ?? 'text'}
              value={v[f.name]}
              placeholder={f.placeholder}
              disabled={disabled}
              onChange={(e) => setV({ ...v, [f.name]: e.target.value })}
              className={f.type === 'color' ? 'w-24! p-1' : undefined}
            />
          </Field>
        ))}
      </div>
      <Button
        type="submit"
        className="self-start"
        disabled={busy || disabled}
        onClick={(e) => {
          e.preventDefault()
          onSave(v)
        }}
      >
        Save
      </Button>
    </>
  )
}

