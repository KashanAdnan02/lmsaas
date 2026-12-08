import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { AppShell } from '../components/AppShell'
import { Async, EmptyRow, ErrorNote, Loading, useBatchPicker } from '../components/data'
import { Badge, Button, ButtonLink, Card, CardToolbar, Field, H2, PageHeader, Segmented, Select, Stat, Table, Td, Textarea, Th, cn, type Tone } from '../components/ui'
import { api } from '../lib/api'
import { date, dateTime, SUB, waiting } from '../lib/format'
import { useAction, useApi } from '../lib/hooks'
import type { Assignment, Criterion, List, Submission } from '../lib/types'

type Queue = {
  stats: { todo: number | null; resubmitted: number | null; oldestWaiting: string | null; reviewedByMeThisWeek: number | null; avgTurnaroundHours: number | null }
  data: Submission[]
}

const waitTone = (h: number): Tone => (h >= 72 ? 'bad' : h >= 36 ? 'warn' : 'neutral')

export function ReviewQueue() {
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<'todo' | 'resubmitted' | 'done'>('todo')
  const assignmentId = params.get('assignmentId') ?? ''
  const { batch, picker } = useBatchPicker()
  const qs = new URLSearchParams({ filter: tab, ...(assignmentId && { assignmentId }), ...(batch && { batchId: batch.id }) }).toString()
  const queue = useApi<Queue>(`~/reviews/queue?${qs}`)
  const assignments = useApi<List<Assignment>>(batch ? `~/assignments?batchId=${batch.id}` : null)
  const s = queue.data?.stats
  const oldestH = s?.oldestWaiting ? Math.round((Date.now() - Date.parse(s.oldestWaiting)) / 36e5) : null
  const first = tab !== 'done' ? queue.data?.data[0] : undefined

  return (
    <AppShell role="mentor">
      <PageHeader
        eyebrow={batch ? `Mentor · ${batch.programName} · ${batch.name}` : 'Mentor'}
        title="Review queue"
        actions={
          <>
            {picker}
            {first && (
              <ButtonLink to={`/mentor/review/${first.id}`} variant="primary">
                Start next review
              </ButtonLink>
            )}
          </>
        }
      />
      <ErrorNote error={queue.error} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
        <Stat size="md" className="p-[18px]!" label="Waiting for review" value={s?.todo ?? 0} />
        <Stat size="md" className="p-[18px]!" label="Oldest waiting" value={oldestH === null ? '—' : waiting(oldestH)} valueClass={oldestH !== null && oldestH >= 72 ? 'text-bad' : undefined} />
        <Stat size="md" className="p-[18px]!" label="Reviewed by you this week" value={s?.reviewedByMeThisWeek ?? 0} />
        <Stat size="md" className="p-[18px]!" label="Avg turnaround" value={s?.avgTurnaroundHours ? waiting(Math.round(s.avgTurnaroundHours)) : '—'} />
      </div>
      <Card className="overflow-hidden">
        <CardToolbar>
          <Segmented
            label="Queue filter"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'todo', label: `To review · ${s?.todo ?? 0}` },
              { id: 'resubmitted', label: `Resubmitted · ${s?.resubmitted ?? 0}` },
              { id: 'done', label: 'Done' },
            ]}
          />
          <label className="flex-[0_1_260px]">
            <span className="sr-only">Assignment</span>
            <Select compact value={assignmentId} onChange={(e) => setParams(e.target.value ? { assignmentId: e.target.value } : {})}>
              <option value="">All assignments</option>
              {assignments.data?.data.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </Select>
          </label>
        </CardToolbar>
        <Table>
          <thead>
            <tr>
              <Th>Student</Th>
              <Th>Assignment</Th>
              <Th>Attempt</Th>
              <Th>Submitted</Th>
              <Th>{tab === 'done' ? 'Score' : 'Waiting'}</Th>
              <Th>Status</Th>
              <Th>
                <span className="sr-only">Action</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {!queue.data && <EmptyRow cols={7}>Loading…</EmptyRow>}
            {queue.data?.data.length === 0 && <EmptyRow cols={7}>{tab === 'done' ? 'Nothing reviewed yet.' : 'All caught up — nothing waiting.'}</EmptyRow>}
            {queue.data?.data.map((r) => (
              <tr key={r.id}>
                <Td v="strong">{r.studentName}</Td>
                <Td>{r.assignmentTitle}</Td>
                <Td v="muted">#{r.attempt}</Td>
                <Td v="muted" nowrap>
                  {dateTime(r.submittedAt)}
                </Td>
                <Td>{tab === 'done' ? r.score : <Badge tone={waitTone(r.waitingHours ?? 0)}>{waiting(r.waitingHours ?? 0)}</Badge>}</Td>
                <Td>
                  <Badge tone={SUB[r.status].tone}>{SUB[r.status].label}</Badge>
                </Td>
                <Td v="right">
                  <ButtonLink to={`/mentor/review/${r.id}`} size="sm">
                    {tab === 'done' ? 'View' : 'Review'}
                  </ButtonLink>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </AppShell>
  )
}

/** /mentor/review without an id → jump to the oldest waiting submission. */
export function NextReview() {
  const queue = useApi<Queue>('~/reviews/queue?filter=todo')
  if (queue.data) return <Navigate to={queue.data.data[0] ? `/mentor/review/${queue.data.data[0].id}` : '/mentor'} replace />
  return (
    <AppShell role="mentor">
      <Loading />
    </AppShell>
  )
}

const LEVELS = ['Missing', 'Partial', 'Good', 'Excellent']
const FACTOR = [0, 0.4, 0.75, 1]

type Detail = Submission & {
  rubric: Criterion[]
  scores: { criterionId: string; level: number; points: number }[]
  previousAttempts: { id: string; attempt: number; status: Submission['status']; score: number | null; feedback: string | null; reviewedAt: string | null; reviewerName: string | null }[]
}

export function ReviewSubmission() {
  const { submissionId = '' } = useParams()
  const detail = useApi<Detail>(`~/submissions/${submissionId}`)
  const nav = useNavigate()
  const act = useAction()
  const [sel, setSel] = useState<Record<string, number>>({})
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    if (detail.data) {
      setSel(Object.fromEntries(detail.data.scores.map((s) => [s.criterionId, s.level])))
      setFeedback(detail.data.feedback ?? '')
    }
  }, [detail.data])

  const submit = async (decision: 'approve' | 'request_changes') => {
    const d = detail.data!
    const r = await act.run(() =>
      api(`~/submissions/${d.id}/review`, { body: { decision, feedback, scores: d.rubric.map((c) => ({ criterionId: c.id, level: sel[c.id] })) } }),
    )
    if (!r) return
    const q = await api<Queue>('~/reviews/queue?filter=todo').catch(() => null)
    const next = q?.data.find((x) => x.id !== d.id)
    nav(next ? `/mentor/review/${next.id}` : '/mentor')
  }

  return (
    <AppShell role="mentor">
      <Async {...detail}>
        {(d) => {
          const reviewed = d.status === 'approved' || d.status === 'changes_requested'
          const pts = d.rubric.map((c) => (sel[c.id] === undefined ? null : Math.round(c.weight * FACTOR[sel[c.id]])))
          const total = pts.reduce<number>((a, b) => a + (b ?? 0), 0)
          const complete = d.rubric.every((c) => sel[c.id] !== undefined)
          return (
            <>
              <PageHeader
                breadcrumb={[{ label: 'Review queue', to: '/mentor' }, { label: d.studentName }]}
                title={d.assignmentTitle}
                meta={
                  <>
                    <Badge tone={SUB[d.status].tone}>
                      Attempt {d.attempt} · {SUB[d.status].label}
                    </Badge>
                    <span>{d.studentName}</span>
                    <span>Submitted {dateTime(d.submittedAt)}</span>
                  </>
                }
                actions={<ButtonLink to="/mentor">{reviewed ? 'Back' : 'Skip'}</ButtonLink>}
              />
              <div className="flex flex-wrap items-start gap-6">
                <div className="flex min-w-0 flex-[3_1_480px] flex-col gap-6">
                  <Card className="flex flex-col gap-4 p-6">
                    <H2>Submission</H2>
                    <dl className="m-0 flex flex-col gap-3.5 text-sm">
                      {(
                        [
                          ['Repository', d.repoUrl && <a href={d.repoUrl} target="_blank" rel="noreferrer" className="font-medium break-all no-underline">{d.repoUrl.replace(/^https?:\/\//, '')}</a>],
                          ['Live URL', d.liveUrl && <a href={d.liveUrl} target="_blank" rel="noreferrer" className="font-medium break-all no-underline">{d.liveUrl.replace(/^https?:\/\//, '')}</a>],
                          ['Commit', d.commitSha && <code className="rounded-md bg-chip px-2 py-[3px] text-[13px]">{d.commitSha}</code>],
                          ['Student note', d.note && <span className="leading-[1.55]">{d.note}</span>],
                        ] as [string, React.ReactNode][]
                      )
                        .filter(([, v]) => v)
                        .map(([k, v]) => (
                          <div key={k} className="flex flex-wrap gap-x-4 gap-y-1">
                            <dt className="w-[140px] text-muted">{k}</dt>
                            <dd className="m-0 min-w-0 flex-[1_1_240px]">{v}</dd>
                          </div>
                        ))}
                    </dl>
                  </Card>
                  {d.previousAttempts.map((p) => (
                    <Card key={p.id} className="flex flex-col gap-3 p-6">
                      <H2>Previous feedback · Attempt {p.attempt}</H2>
                      <p className="m-0 text-sm leading-[1.6] whitespace-pre-line text-ink-2">{p.feedback ?? 'Not reviewed.'}</p>
                      <div className="text-[13px] text-muted">
                        {p.reviewerName ?? '—'} · {date(p.reviewedAt, { month: 'short', day: 'numeric' })} · Score {p.score ?? '—'} / 100 · {SUB[p.status].label}
                      </div>
                    </Card>
                  ))}
                </div>
                <Card className="flex min-w-0 flex-[2_1_360px] flex-col gap-5 p-6">
                  <div className="flex items-baseline justify-between">
                    <H2>Score</H2>
                    <div>
                      <span className="font-serif text-[28px] font-semibold">{total}</span>
                      <span className="text-sm text-muted"> / 100</span>
                    </div>
                  </div>
                  <ErrorNote error={act.error} />
                  {d.rubric.map((c, i) => (
                    <div key={c.id} className="flex flex-col gap-2 border-b border-line-soft pb-4">
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="font-semibold">{c.name}</span>
                        <span className="text-muted">
                          {pts[i] ?? '—'} / {c.weight}
                        </span>
                      </div>
                      {c.description && <div className="text-[13px] text-muted">{c.description}</div>}
                      <div role="group" aria-label={`${c.name} rating`} className="grid grid-cols-4 gap-1.5">
                        {LEVELS.map((label, j) => {
                          const on = sel[c.id] === j
                          return (
                            <button
                              key={label}
                              type="button"
                              aria-pressed={on}
                              disabled={reviewed}
                              onClick={() => setSel({ ...sel, [c.id]: j })}
                              className={cn(
                                'h-9 cursor-pointer rounded-md border text-[13px] disabled:cursor-default',
                                on ? 'border-brand bg-brand font-semibold text-white' : 'border-field bg-surface text-ink-2 hover:bg-subtle',
                              )}
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                  <Field label="Feedback to student">
                    <Textarea rows={5} value={feedback} disabled={reviewed} onChange={(e) => setFeedback(e.target.value)} placeholder="What went well, and what to change…" />
                  </Field>
                  {reviewed ? (
                    <p className="m-0 text-sm text-muted">
                      Reviewed by {d.reviewerName} on {date(d.reviewedAt)}.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2.5">
                      <Button className="flex-[1_1_140px]" disabled={act.busy || !complete || !feedback.trim()} onClick={() => submit('request_changes')}>
                        Request changes
                      </Button>
                      <Button variant="primary" className="flex-[1_1_140px]" disabled={act.busy || !complete || !feedback.trim()} onClick={() => submit('approve')}>
                        Approve
                      </Button>
                    </div>
                  )}
                  {!reviewed && !complete && <p className="m-0 text-[13px] text-muted">Score every criterion and write feedback to finish.</p>}
                </Card>
              </div>
            </>
          )
        }}
      </Async>
    </AppShell>
  )
}
