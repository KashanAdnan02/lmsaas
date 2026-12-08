import type { NextFunction, Request, Response } from 'express'
import { sql, now } from '../db'
import { sha256, verifyToken } from '../lib/auth'
import { forbidden, notFound, paymentRequired, unauthorized } from '../lib/http'
import { effectivePlan, FEATURES, PLANS, PLAN_IDS, type Feature, type Plan } from '../plans'

export type Role = 'owner' | 'admin' | 'instructor' | 'mentor' | 'student'
export const STAFF: Role[] = ['owner', 'admin']

export type UserRow = { id: string; email: string; name: string; password_hash: string | null; created_at: string }
export type TenantRow = {
  id: string
  name: string
  slug: string
  size: string | null
  logo_url: string | null
  brand_color: string | null
  custom_domain: string | null
  discord_webhook_url: string | null
  slack_webhook_url: string | null
  plan: string
  billing_interval: string | null
  subscription_status: string | null
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  current_period_end: string | null
  cancel_at_period_end: number
  trial_ends_at: string | null
  created_at: string
}

export type Ctx = { tenant: TenantRow; role: Role; plan: Plan; userId: string; viaApiKey: boolean }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow
      apiKeyTenantId?: string
      ctx?: Ctx
    }
  }
}

function bearer(req: Request) {
  const h = req.headers.authorization
  return h?.startsWith('Bearer ') ? h.slice(7).trim() : null
}

/** Resolve the caller from a JWT or a tenant API key (keys start with `cdk_`). */
function resolve(req: Request) {
  const token = bearer(req)
  if (!token) return
  if (token.startsWith('cdk_')) {
    const key = sql.get<{ id: string; tenant_id: string; created_by: string }>('SELECT id, tenant_id, created_by FROM api_keys WHERE key_hash = ?', sha256(token))
    if (!key) return
    sql.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', now(), key.id)
    req.user = sql.get<UserRow>('SELECT * FROM users WHERE id = ?', key.created_by)
    req.apiKeyTenantId = key.tenant_id
    return
  }
  const uid = verifyToken(token)
  if (uid) req.user = sql.get<UserRow>('SELECT * FROM users WHERE id = ?', uid)
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  resolve(req)
  next()
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  resolve(req)
  if (!req.user) throw unauthorized()
  next()
}

/** Mounted on /api/tenants/:tenantId — loads the tenant and the caller's role in it. */
export function tenantContext(req: Request, _res: Response, next: NextFunction) {
  const tenantId = String(req.params.tenantId)
  const user = req.user!
  const tenant = sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ? OR slug = ?', tenantId, tenantId)
  if (!tenant) throw notFound('Academy')
  const plan = effectivePlan(tenant)

  if (req.apiKeyTenantId) {
    if (req.apiKeyTenantId !== tenant.id) throw forbidden('This API key belongs to a different academy')
    if (!plan.features.includes('api_access')) throw needFeature('api_access', plan)
    req.ctx = { tenant, role: 'admin', plan, userId: user.id, viaApiKey: true }
    return next()
  }

  const m = sql.get<{ role: Role; status: string }>('SELECT role, status FROM memberships WHERE tenant_id = ? AND user_id = ?', tenant.id, user.id)
  if (!m) throw notFound('Academy')
  if (m.status !== 'active') throw forbidden('Your access to this academy is suspended')
  req.ctx = { tenant, role: m.role, plan, userId: user.id, viaApiKey: false }
  next()
}

/** Restrict a route to some roles within the current tenant. */
export const allow =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.ctx || !roles.includes(req.ctx.role)) throw forbidden(`Only ${roles.join(', ')} can do this`)
    next()
  }

function cheapestPlanWith(f: Feature) {
  return PLAN_IDS.map((id) => PLANS[id]).find((p) => p.features.includes(f))!
}

export function needFeature(f: Feature, current: Plan) {
  const up = cheapestPlanWith(f)
  return paymentRequired(`${FEATURES[f]} is available on the ${up.name} plan and above`, {
    feature: f,
    currentPlan: current.id,
    requiredPlan: up.id,
  })
}

/** Gate a route behind a plan feature. */
export const requireFeature = (f: Feature) => (req: Request, _res: Response, next: NextFunction) => {
  const plan = req.ctx!.plan
  if (!plan.features.includes(f)) throw needFeature(f, plan)
  next()
}

export const isStaff = (ctx: Ctx) => STAFF.includes(ctx.role)
