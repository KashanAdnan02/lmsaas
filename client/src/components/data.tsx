import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../lib/api'
import { useApi, useStored } from '../lib/hooks'
import type { Batch, List } from '../lib/types'
import { Card, Select, Td, cn } from './ui'

const PLAN_NAME: Record<string, string> = { starter: 'Starter', growth: 'Growth', academy: 'Academy' }

/** Error message box. A 402 (plan limit / paid feature) gets an upgrade link. */
export function ErrorNote({ error, className }: { error: ApiError | Error | null | undefined; className?: string }) {
  if (!error) return null
  const e = error as ApiError
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-4 py-3 text-sm',
        e.needsUpgrade ? 'border-warn-line bg-warn-soft text-warn-ink' : 'border-bad/30 bg-bad-soft text-bad',
        className,
      )}
    >
      <span>{e.message}</span>
      {e.needsUpgrade && (
        <Link to="/owner/billing" className="font-semibold text-brand no-underline">
          {e.details?.requiredPlan ? `Upgrade to ${PLAN_NAME[e.details.requiredPlan] ?? e.details.requiredPlan}` : 'See plans'} →
        </Link>
      )}
    </div>
  )
}

export function Notice({ tone = 'info', children, className }: { tone?: 'info' | 'ok' | 'warn'; children: ReactNode; className?: string }) {
  const c = { info: 'bg-brand-soft text-brand', ok: 'bg-ok-soft text-ok', warn: 'border border-warn-line bg-warn-soft text-warn-ink' }[tone]
  return <div className={cn('rounded-[10px] px-4 py-3 text-sm leading-normal', c, className)}>{children}</div>
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2.5 py-6 text-sm text-muted" role="status">
      <span className="size-4 animate-spin rounded-full border-2 border-line border-t-brand" />
      {label}
    </div>
  )
}

/** Shows loading / error, then children once data is present. */
export function Async<T>({ data, error, loading, children }: { data: T | undefined; error: ApiError | null; loading?: boolean; children: (d: T) => ReactNode }) {
  if (data !== undefined) return <>{children(data)}</>
  if (error) return <ErrorNote error={error} />
  if (loading !== false) return <Loading />
  return null
}

export function EmptyRow({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <Td colSpan={cols} className="py-10 text-center text-muted">
        {children}
      </Td>
    </tr>
  )
}

export function EmptyCard({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <div className="font-serif text-lg font-semibold">{title}</div>
      {children && <div className="max-w-[440px] text-sm leading-normal text-muted">{children}</div>}
    </Card>
  )
}

/**
 * The batch the user is working in (instructor / mentor / student pages).
 * Remembered across pages; defaults to the first running batch.
 */
export function useBatchPicker() {
  const { data, error, loading } = useApi<List<Batch>>('~/batches')
  const [stored, setStored] = useStored('cd_batch')
  const batches = useMemo(() => (data?.data ?? []).filter((b) => b.status !== 'archived'), [data])
  const batch = batches.find((b) => b.id === stored) ?? batches.find((b) => b.status === 'active') ?? batches[0]
  useEffect(() => {
    if (batch && batch.id !== stored) setStored(batch.id)
  }, [batch, stored, setStored])

  const picker =
    batches.length > 1 ? (
      <label>
        <span className="sr-only">Batch</span>
        <Select compact value={batch?.id ?? ''} onChange={(e) => setStored(e.target.value)} className="w-auto! min-w-[200px]">
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.programName} · {b.name}
            </option>
          ))}
        </Select>
      </label>
    ) : null

  return { batches, batch, batchId: batch?.id, setBatchId: setStored, picker, error, loading: loading && !data }
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="min-h-8 cursor-pointer border-0 bg-transparent p-0 text-sm font-medium text-brand hover:text-brand-dark"
      onClick={() => {
        void navigator.clipboard?.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? 'Copied' : label}
    </button>
  )
}

/** Simple dialog-like panel used for inline forms. */
export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4 border-brand/40 p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 font-serif text-xl font-semibold">{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="size-9 cursor-pointer rounded-lg border-0 bg-transparent text-lg text-muted hover:bg-subtle">
          ✕
        </button>
      </div>
      {children}
    </Card>
  )
}
