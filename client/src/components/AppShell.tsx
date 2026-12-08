import { useState, type ReactNode } from 'react'
import { Navigate, NavLink, useLocation, useNavigate } from 'react-router'
import { ROLE_LABEL } from '../lib/format'
import { homeFor, useSession, type Role as MemberRole } from '../lib/session'
import { Loading } from './data'
import { Avatar, Logo, cn } from './ui'

/** Which part of the app a page belongs to. */
export type Role = 'owner' | 'instructor' | 'mentor' | 'student'

const NAV: Record<Role, { label: string; to: string }[]> = {
  owner: [
    { label: 'Dashboard', to: '/owner' },
    { label: 'Students', to: '/owner/students' },
    { label: 'Fees & payments', to: '/owner/fees' },
    { label: 'Programs & batches', to: '/owner/batches' },
    { label: 'People & invites', to: '/owner/people' },
    { label: 'Plan & billing', to: '/owner/billing' },
    { label: 'Settings', to: '/owner/settings' },
  ],
  instructor: [
    { label: 'Dashboard', to: '/instructor' },
    { label: 'Course outline', to: '/instructor/outline' },
    { label: 'Assignments', to: '/instructor/assignments' },
    { label: 'New assignment', to: '/instructor/assignments/new' },
    { label: 'Class & attendance', to: '/instructor/attendance' },
    { label: 'Announcements', to: '/instructor/announcements' },
  ],
  mentor: [{ label: 'Review queue', to: '/mentor' }],
  student: [
    { label: 'Dashboard', to: '/student' },
    { label: 'Course outline', to: '/student/outline' },
    { label: 'Assignments', to: '/student/assignments' },
    { label: 'My progress', to: '/student/progress' },
    { label: 'Fees & payments', to: '/student/fees' },
    { label: 'Certificate', to: '/student/certificate' },
  ],
}

const AREA_LABEL: Record<Role, string> = { owner: 'Academy admin', instructor: 'Teaching', mentor: 'Reviews', student: 'Learning' }

/** Areas each member role may open. Staff can see everything except the student area. */
export function areasFor(role: MemberRole | undefined): Role[] {
  if (role === 'owner' || role === 'admin') return ['owner', 'instructor', 'mentor']
  if (role === 'instructor') return ['instructor', 'mentor']
  if (role === 'mentor') return ['mentor']
  if (role === 'student') return ['student']
  return []
}

const planLabel = (p: string) => p[0].toUpperCase() + p.slice(1)

function SidebarContent({ area, onNavigate }: { area: Role; onNavigate?: () => void }) {
  const { user, current, memberships, switchTenant, signOut } = useSession()
  const navigate = useNavigate()
  const role = current!.role
  const others = areasFor(role).filter((a) => a !== area)
  return (
    <div className="flex flex-col gap-7 px-4 py-6">
      <div className="hidden px-2 lg:block">
        <Logo to={homeFor(role)} />
      </div>

      <div className="flex flex-col gap-2">
        <div className="px-2 text-xs font-medium tracking-[0.05em] text-muted uppercase">Academy</div>
        <label className="relative flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-subtle px-3 py-2 text-left text-sm text-ink focus-within:border-brand hover:border-field">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-semibold">{current!.tenant.name}</span>
            <span className="text-xs text-muted">
              {ROLE_LABEL[role]} · {planLabel(current!.tenant.plan)} plan
            </span>
          </span>
          {memberships.length > 1 && (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-none text-muted" aria-hidden="true">
                <path d="m7 15 5 5 5-5" />
                <path d="m7 9 5-5 5 5" />
              </svg>
              <select
                aria-label="Switch academy"
                value={current!.tenant.id}
                onChange={(e) => {
                  const m = memberships.find((x) => x.tenant.id === e.target.value)!
                  switchTenant(m.tenant.id)
                  onNavigate?.()
                  navigate(homeFor(m.role))
                }}
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                {memberships.map((m) => (
                  <option key={m.tenant.id} value={m.tenant.id}>
                    {m.tenant.name} · {ROLE_LABEL[m.role]}
                  </option>
                ))}
              </select>
            </>
          )}
        </label>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-0.5">
        {NAV[area].map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'group flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm no-underline',
                isActive ? 'bg-brand-soft font-semibold text-brand' : 'text-ink-2 hover:bg-subtle hover:text-ink',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className={cn('size-1.5 flex-none rounded-full', isActive ? 'bg-brand' : 'bg-field')} />
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {others.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line-soft pt-5">
          <div className="px-2 text-xs font-medium tracking-[0.05em] text-muted uppercase">Switch view</div>
          <div className="flex flex-wrap gap-1.5 px-2">
            {others.map((a) => (
              <NavLink
                key={a}
                to={NAV[a][0].to}
                onClick={onNavigate}
                className="rounded-md border border-line px-2 py-1 text-[13px] text-brand no-underline hover:border-field hover:bg-subtle"
              >
                {AREA_LABEL[a]}
              </NavLink>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2.5 border-t border-line-soft px-2 pt-3">
        <Avatar name={user!.name} tone="brand" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{user!.name}</span>
          <button
            type="button"
            onClick={() => {
              signOut()
              navigate('/')
            }}
            className="cursor-pointer border-0 bg-transparent p-0 text-left text-xs text-muted hover:text-ink"
          >
            Sign out
          </button>
        </span>
      </div>
    </div>
  )
}

export function FullPageLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas">
      <Loading />
    </div>
  )
}

export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { ready, user, current } = useSession()
  const loc = useLocation()

  if (!ready) return <FullPageLoading />
  if (!user) return <Navigate to="/" replace state={{ from: loc.pathname + loc.search }} />
  if (!current) return <Navigate to="/onboarding/academy" replace />
  if (!areasFor(current.role).includes(role)) return <Navigate to={homeFor(current.role)} replace />

  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <Logo to={homeFor(current.role)} />
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg border border-field bg-surface text-ink"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {open ? (
              <>
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </>
            ) : (
              <>
                <path d="M4 6h16" />
                <path d="M4 12h16" />
                <path d="M4 18h16" />
              </>
            )}
          </svg>
        </button>
      </header>
      {open && (
        <div className="border-b border-line bg-surface lg:hidden">
          <SidebarContent area={role} onNavigate={() => setOpen(false)} />
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="hidden w-60 flex-none border-r border-line bg-surface lg:block">
        <div className="sticky top-0 max-h-screen overflow-y-auto">
          <SidebarContent area={role} />
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 pt-6 pb-14 sm:px-6 lg:px-10 lg:pt-8">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-6">{children}</div>
      </main>
    </div>
  )
}

/** Simple centered layout with a top bar (accept invite, academy setup, verify) */
export function PublicShell({ right, children, width = 'md' }: { right?: ReactNode; children: ReactNode; width?: 'sm' | 'md' }) {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="flex items-center justify-between gap-4 border-b border-line bg-surface px-4 py-5 sm:px-8">
        <Logo />
        <div className="text-sm text-muted">{right}</div>
      </header>
      <div className={cn('mx-auto flex flex-col gap-6 px-4 py-12 sm:px-6 sm:py-14', width === 'sm' ? 'max-w-[520px]' : 'max-w-[640px]')}>
        {children}
      </div>
    </div>
  )
}

/** Split layout with the navy brand panel (sign in / sign up) */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink md:flex-row">
      <div className="flex flex-col justify-between gap-12 bg-brand p-8 text-white md:min-h-screen md:flex-1 md:p-12">
        <Logo inverted />
        <div className="flex max-w-[460px] flex-col gap-6">
          <p className="m-0 font-serif text-[28px] leading-[1.2] font-medium md:text-[38px]">
            Run your coding bootcamp in one place — from first class to certificate.
          </p>
          <ul className="m-0 flex list-none flex-col gap-3 p-0 text-[15px] text-brand-fg">
            {[
              'Attendance in one click, every class',
              'GitHub-based assignments with rubrics',
              'Mentor review queue and at-risk alerts',
              'Verifiable certificates on completion',
            ].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="size-1.5 rounded-full bg-white" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="text-[13px] text-brand-fg-2">© 2026 CohortDesk · Privacy · Terms</div>
      </div>
      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-[400px]">{children}</div>
      </div>
    </div>
  )
}
