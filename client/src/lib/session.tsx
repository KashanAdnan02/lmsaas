import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, store } from './api'

export type Role = 'owner' | 'admin' | 'instructor' | 'mentor' | 'student'
export type PlanId = 'free' | 'starter' | 'growth' | 'academy'
export type TenantSummary = { id: string; name: string; slug: string; logoUrl: string | null; plan: PlanId; features: string[] }
export type Membership = { role: Role; tenant: TenantSummary }
export type User = { id: string; email: string; name: string }
export type AuthPayload = { token: string; user: User; memberships: Membership[]; tenantId?: string }

type Session = {
  ready: boolean
  user: User | null
  memberships: Membership[]
  current: Membership | null
  signIn: (p: AuthPayload) => void
  signOut: () => void
  switchTenant: (tenantId: string) => void
  refresh: () => Promise<void>
}

const Ctx = createContext<Session | null>(null)

/** Where each role lands after signing in. */
export function homeFor(role: Role | undefined) {
  if (role === 'owner' || role === 'admin') return '/owner'
  if (role === 'instructor') return '/instructor'
  if (role === 'mentor') return '/mentor'
  if (role === 'student') return '/student'
  return '/onboarding/academy'
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!store.token)
  const [user, setUser] = useState<User | null>(null)
  const [memberships, setMemberships] = useState<Membership[]>([])
  const [tenantId, setTenantId] = useState(store.tenantId)

  const apply = useCallback((u: User | null, ms: Membership[], preferred?: string | null) => {
    setUser(u)
    setMemberships(ms)
    const pick = ms.find((m) => m.tenant.id === preferred) ?? ms.find((m) => m.tenant.id === store.tenantId) ?? ms[0]
    store.tenantId = pick?.tenant.id ?? null
    setTenantId(store.tenantId)
  }, [])

  const signOut = useCallback(() => {
    store.token = null
    store.tenantId = null
    setUser(null)
    setMemberships([])
    setTenantId(null)
  }, [])

  const refresh = useCallback(async () => {
    if (!store.token) return
    try {
      const me = await api<{ user: User; memberships: Membership[] }>('/auth/me')
      apply(me.user, me.memberships)
    } catch {
      signOut()
    } finally {
      setReady(true)
    }
  }, [apply, signOut])

  useEffect(() => {
    void refresh()
    const onUnauthorized = () => signOut()
    window.addEventListener('cd:unauthorized', onUnauthorized)
    return () => window.removeEventListener('cd:unauthorized', onUnauthorized)
  }, [refresh, signOut])

  const value = useMemo<Session>(
    () => ({
      ready,
      user,
      memberships,
      current: memberships.find((m) => m.tenant.id === tenantId) ?? null,
      signIn: (p) => {
        store.token = p.token
        apply(p.user, p.memberships, p.tenantId)
        setReady(true)
      },
      signOut,
      switchTenant: (id) => {
        store.tenantId = id
        setTenantId(id)
      },
      refresh,
    }),
    [ready, user, memberships, tenantId, apply, signOut, refresh],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useSession must be inside SessionProvider')
  return s
}
