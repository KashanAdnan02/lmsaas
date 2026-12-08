import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { AuthShell, FullPageLoading, PublicShell } from '../components/AppShell'
import { ErrorNote, Loading, Notice } from '../components/data'
import { Button, ButtonLink, Card, Check, Checkbox, Detail, Field, H1, Input, TextLink, cn } from '../components/ui'
import { api } from '../lib/api'
import { date, ROLE_LABEL } from '../lib/format'
import { useAction, useApi } from '../lib/hooks'
import { homeFor, useSession, type AuthPayload } from '../lib/session'
import type { Tenant } from '../lib/types'

const val = (e: FormEvent<HTMLFormElement>, name: string) => String(new FormData(e.currentTarget).get(name) ?? '').trim()

/* ============ Sign in ============ */

export function SignIn() {
  const { ready, user, current, signIn } = useSession()
  const nav = useNavigate()
  const loc = useLocation()
  const { busy, error, run } = useAction()

  if (!ready) return <FullPageLoading />
  if (user) return <Navigate to={(loc.state as { from?: string } | null)?.from ?? homeFor(current?.role)} replace />

  return (
    <AuthShell>
      <form
        className="flex flex-col gap-6"
        onSubmit={async (e) => {
          e.preventDefault()
          const r = await run(() => api<AuthPayload>('/auth/login', { body: { email: val(e, 'email'), password: val(e, 'password') } }))
          if (r) {
            signIn(r)
            nav((loc.state as { from?: string } | null)?.from ?? homeFor(r.memberships[0]?.role), { replace: true })
          }
        }}
      >
        <div className="flex flex-col gap-2">
          <H1>Welcome back</H1>
          <p className="m-0 text-[15px] text-muted">Sign in to your academy workspace.</p>
        </div>
        <ErrorNote error={error} />
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" placeholder="you@academy.com" required />
        </Field>
        <Field label="Password">
          <Input name="password" type="password" autoComplete="current-password" placeholder="••••••••" required />
        </Field>
        <Button type="submit" variant="primary" size="lg" block disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="m-0 text-center text-sm text-muted">
          New to CohortDesk? <TextLink to="/signup">Create an academy</TextLink>
        </p>
        <p className="m-0 rounded-lg bg-brand-soft px-3.5 py-3 text-[13px] leading-normal text-brand">
          Joining as a student, mentor or instructor? Open the invite link your academy sent you.
        </p>
      </form>
    </AuthShell>
  )
}

/* ============ Sign up ============ */

export function SignUp() {
  const { user, signIn } = useSession()
  const nav = useNavigate()
  const { busy, error, run } = useAction()
  if (user) return <Navigate to="/onboarding/academy" replace />
  return (
    <AuthShell>
      <form
        className="flex flex-col gap-[22px]"
        onSubmit={async (e) => {
          e.preventDefault()
          const r = await run(() => api<AuthPayload>('/auth/signup', { body: { name: val(e, 'name'), email: val(e, 'email'), password: val(e, 'password') } }))
          if (r) {
            signIn(r)
            nav('/onboarding/academy')
          }
        }}
      >
        <div className="flex flex-col gap-2">
          <H1>Create your academy</H1>
          <p className="m-0 text-[15px] text-muted">Free for up to 15 students. No card required.</p>
        </div>
        <ErrorNote error={error} />
        <Field label="Full name">
          <Input name="name" autoComplete="name" placeholder="Your name" required />
        </Field>
        <Field label="Work email">
          <Input name="email" type="email" autoComplete="email" placeholder="you@academy.com" required />
        </Field>
        <Field label="Password">
          <Input name="password" type="password" autoComplete="new-password" placeholder="At least 8 characters" minLength={8} required />
        </Field>
        <Checkbox required label={<span className="text-muted">I agree to the Terms of Service and Privacy Policy.</span>} />
        <Button type="submit" variant="primary" size="lg" block disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
        <p className="m-0 rounded-lg bg-brand-soft px-3.5 py-3 text-[13px] leading-normal text-brand">
          Joining as a student or mentor? Use the invite link your academy sent you.
        </p>
        <p className="m-0 text-center text-sm text-muted">
          Already have an account? <TextLink to="/">Sign in</TextLink>
        </p>
      </form>
    </AuthShell>
  )
}

/* ============ Create academy ============ */

const SIZES = ['Under 15', '15–75', '75–300', '300+']
const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

export function CreateAcademy() {
  const { ready, user, memberships, refresh, switchTenant } = useSession()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const { busy, error, run } = useAction()
  const steps = ['Academy', 'Invite your team', 'First batch']

  if (!ready) return <FullPageLoading />
  if (!user) return <Navigate to="/signup" replace />

  return (
    <PublicShell right={`Signed in as ${user.email}`}>
      <ol aria-label="Setup steps" className="m-0 flex list-none flex-wrap gap-2 p-0 text-sm">
        {steps.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden="true" className="mr-2 h-px w-10 bg-field" />}
            <span
              className={cn(
                'inline-flex size-[26px] items-center justify-center rounded-full text-[13px]',
                i === 0 ? 'bg-brand text-white' : 'border border-field text-muted',
              )}
            >
              {i + 1}
            </span>
            <span className={i === 0 ? 'font-semibold text-brand' : 'text-muted'}>{s}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-2">
        <H1>Set up your academy</H1>
        <p className="m-0 text-[15px] leading-normal text-muted">
          This is the workspace your instructors, mentors and students will join. You can change any of this later.
        </p>
      </div>
      {memberships.length > 0 && (
        <Notice>
          You already belong to {memberships.map((m) => m.tenant.name).join(', ')}. <Link to={homeFor(memberships[0].role)}>Go to your workspace →</Link>
        </Notice>
      )}
      <Card
        as="form"
        className="flex flex-col gap-5 p-7"
      >
        <ErrorNote error={error} />
        <Field label="Academy name">
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (!slugTouched) setSlug(slugify(e.target.value))
            }}
            placeholder="e.g. Aaghaaz Tech"
            required
            minLength={2}
          />
        </Field>
        <Field label="Workspace address">
          <span className="flex items-stretch overflow-hidden rounded-lg border border-field bg-surface focus-within:border-brand">
            <input
              value={slug}
              onChange={(e) => {
                setSlugTouched(true)
                setSlug(slugify(e.target.value))
              }}
              className="h-11 min-w-0 flex-1 border-0 px-3 text-sm outline-none"
              placeholder="your-academy"
            />
            <span className="flex items-center border-l border-line bg-subtle px-3 text-sm font-normal text-muted">.cohortdesk.com</span>
          </span>
        </Field>
        <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
          <legend className="mb-2.5 text-[13px] font-medium">How many active students do you teach?</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SIZES.map((s) => (
              <label key={s} className="cursor-pointer">
                <input type="radio" name="size" value={s} defaultChecked={s === '15–75'} className="peer sr-only" />
                <span className="flex h-11 items-center justify-center rounded-lg border border-field text-sm peer-checked:border-2 peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:font-semibold peer-checked:text-brand peer-focus-visible:outline-2 peer-focus-visible:outline-brand">
                  {s}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="m-0 text-[13px] text-muted">You start on the Free plan (15 students, 1 batch). Upgrade any time from Plan &amp; billing.</p>
        <div className="flex flex-wrap justify-between gap-3 border-t border-line-soft pt-5">
          <ButtonLink to="/">Back</ButtonLink>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || name.trim().length < 2}
            onClick={async (e) => {
              e.preventDefault()
              const form = (e.currentTarget as HTMLButtonElement).form!
              const size = String(new FormData(form).get('size') ?? '')
              const t = await run(() => api<Tenant>('/tenants', { body: { name: name.trim(), slug: slug || undefined, size } }))
              if (t) {
                await refresh()
                switchTenant(t.id)
                nav('/owner/people')
              }
            }}
          >
            {busy ? 'Creating…' : 'Continue to invites'}
          </Button>
        </div>
      </Card>
    </PublicShell>
  )
}

/* ============ Accept invite ============ */

type InvitePreview = {
  email: string
  role: string
  academy: { id: string; name: string; logoUrl: string | null }
  batch: string | null
  batchDetails: { name: string; programName: string; startDate: string | null; endDate: string | null; schedule: string | null; durationWeeks: number | null } | null
  invitedBy: string | null
  expiresAt: string
  accountExists: boolean
}

export function AcceptInvite() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const { user, signIn } = useSession()
  const nav = useNavigate()
  const { data, error } = useApi<InvitePreview>(token ? `/invites/${encodeURIComponent(token)}` : null)
  const action = useAction()

  if (!token)
    return (
      <PublicShell width="sm" right={<TextLink to="/">Sign in</TextLink>}>
        <Notice tone="warn">This page needs the full invite link from your email. Ask your academy to resend it.</Notice>
      </PublicShell>
    )

  const signedInAsInvitee = user && data && user.email.toLowerCase() === data.email.toLowerCase()
  const days = data ? Math.max(0, Math.ceil((Date.parse(data.expiresAt) - Date.now()) / 864e5)) : 0

  return (
    <PublicShell width="sm" right={<TextLink to="/">Sign in</TextLink>}>
      {error && <ErrorNote error={error} />}
      {!data && !error && <Loading />}
      {data && (
        <>
          <Card as="div" className="flex flex-col gap-6 p-6 sm:p-8">
            <div className="flex flex-col items-center gap-3.5 text-center">
              {data.academy.logoUrl ? (
                <img src={data.academy.logoUrl} alt="" className="size-14 rounded-xl object-contain" />
              ) : (
                <span className="inline-flex size-14 items-center justify-center rounded-xl bg-brand-soft font-serif text-2xl font-semibold text-brand">{data.academy.name[0]}</span>
              )}
              <H1 className="text-[26px]!">Join {data.academy.name}</H1>
              <p className="m-0 text-[15px] leading-normal text-muted">
                {data.invitedBy ?? 'Your academy'} invited you as {data.role === 'admin' || data.role === 'instructor' ? 'an' : 'a'}{' '}
                <strong className="text-ink">{ROLE_LABEL[data.role]?.toLowerCase()}</strong>
                {data.batchDetails && (
                  <>
                    {' '}
                    in{' '}
                    <strong className="text-ink">
                      {data.batchDetails.programName} · {data.batchDetails.name}
                    </strong>
                  </>
                )}
                .
              </p>
            </div>
            {data.batchDetails && (
              <dl className="m-0 grid grid-cols-2 gap-4 rounded-lg border border-line-soft bg-subtle p-4 text-sm">
                <Detail label="Starts">{date(data.batchDetails.startDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</Detail>
                <Detail label="Schedule">{data.batchDetails.schedule ?? '—'}</Detail>
                <Detail label="Duration">{data.batchDetails.durationWeeks ? `${data.batchDetails.durationWeeks} weeks` : '—'}</Detail>
                <Detail label="Ends">{date(data.batchDetails.endDate)}</Detail>
              </dl>
            )}
            <form
              className="flex flex-col gap-[18px]"
              onSubmit={async (e) => {
                e.preventDefault()
                const body = signedInAsInvitee ? {} : { name: val(e, 'name') || undefined, password: val(e, 'password') }
                const r = await action.run(() => api<AuthPayload>(`/invites/${encodeURIComponent(token)}/accept`, { body }))
                if (r) {
                  signIn(r)
                  nav(homeFor(r.memberships.find((m) => m.tenant.id === r.tenantId)?.role))
                }
              }}
            >
              <ErrorNote error={action.error} />
              {signedInAsInvitee ? (
                <p className="m-0 text-center text-sm text-muted">You’re signed in as {user!.email}.</p>
              ) : data.accountExists ? (
                <Field label={`Password for ${data.email}`} hint="You already have a CohortDesk account — sign in to accept.">
                  <Input name="password" type="password" autoComplete="current-password" required />
                </Field>
              ) : (
                <>
                  <Field label="Full name">
                    <Input name="name" autoComplete="name" placeholder="Your name" required />
                  </Field>
                  <Field label="Create a password">
                    <Input name="password" type="password" autoComplete="new-password" placeholder="At least 8 characters" minLength={8} required />
                  </Field>
                </>
              )}
              <Button type="submit" variant="primary" size="lg" block disabled={action.busy}>
                {action.busy ? 'Joining…' : 'Accept invite and join'}
              </Button>
            </form>
          </Card>
          <p className="m-0 text-center text-[13px] text-muted">
            This invite was sent to {data.email} and expires in {days} day{days === 1 ? '' : 's'}.
          </p>
        </>
      )}
    </PublicShell>
  )
}

/* ============ Verify certificate (public) ============ */

type Verify = {
  valid: boolean
  certificate: { code: string; issuedAt: string; revokedAt: string | null; studentName: string; batchName: string; programName: string; startDate: string | null; endDate: string | null }
  branding: { academyName: string; logoUrl: string | null; poweredBy: string | null }
}

export function VerifyCertificate() {
  const params = useParams()
  const [search, setSearch] = useSearchParams()
  const code = params.code ?? search.get('code') ?? ''
  const { data, error, loading } = useApi<Verify>(code ? `/certificates/verify/${encodeURIComponent(code)}` : null)
  const nav = useNavigate()

  return (
    <PublicShell right="Certificate verification">
      {!code && (
        <div className="flex flex-col gap-2">
          <H1>Verify a certificate</H1>
          <p className="m-0 text-[15px] text-muted">Enter the code printed on a CohortDesk certificate to check it’s genuine.</p>
        </div>
      )}
      {code && loading && <Loading />}
      {code && error && (
        <Card as="div" className="flex items-center gap-3.5 p-6 sm:p-8">
          <span className="inline-flex size-11 flex-none items-center justify-center rounded-full bg-bad-soft text-xl text-bad">✕</span>
          <div>
            <H1 className="text-2xl!">No certificate found</H1>
            <p className="m-0 mt-1 text-sm text-muted">Check the code “{code}” and try again.</p>
          </div>
        </Card>
      )}
      {data && (
        <Card as="div" className="flex flex-col gap-6 p-6 sm:p-8">
          <div className="flex items-center gap-3.5">
            <span className={cn('inline-flex size-11 flex-none items-center justify-center rounded-full', data.valid ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad')}>
              {data.valid ? <Check className="size-[22px]" /> : '✕'}
            </span>
            <div>
              <H1 className="text-2xl!">{data.valid ? 'This certificate is valid' : 'This certificate was revoked'}</H1>
              <p className="m-0 mt-1 text-sm text-muted">
                Issued by {data.branding.academyName}
                {data.branding.poweredBy && ` through ${data.branding.poweredBy}`}
              </p>
            </div>
          </div>
          <dl className="m-0 grid grid-cols-1 gap-5 border-t border-line-soft pt-5 text-[15px] sm:grid-cols-2">
            <Detail label="Awarded to" className="font-serif text-xl font-semibold">
              {data.certificate.studentName}
            </Detail>
            <Detail label="Program">{data.certificate.programName}</Detail>
            <Detail label="Batch">
              {data.certificate.batchName}
              {data.certificate.startDate && ` · ${date(data.certificate.startDate, { month: 'short', year: 'numeric' })} – ${date(data.certificate.endDate, { month: 'short', year: 'numeric' })}`}
            </Detail>
            <Detail label="Issued">{date(data.certificate.issuedAt, { month: 'long', day: 'numeric', year: 'numeric' })}</Detail>
            <Detail label="Verification code" className="font-mono">
              {data.certificate.code}
            </Detail>
          </dl>
        </Card>
      )}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const c = val(e, 'code').toUpperCase()
          if (!c) return
          if (params.code) nav(`/verify?code=${encodeURIComponent(c)}`)
          else setSearch({ code: c })
        }}
      >
        <Field label={code ? 'Check another certificate' : 'Enter a verification code'} className="min-w-0 flex-[1_1_260px]">
          <Input name="code" placeholder="e.g. CD-7K2M-9QXA" className="font-mono uppercase" />
        </Field>
        <Button type="submit" size="lg" className="self-end">
          Verify
        </Button>
      </form>
    </PublicShell>
  )
}
