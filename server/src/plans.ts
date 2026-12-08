/**
 * Plan catalogue — the single source of truth for what each subscription unlocks.
 * Prices are in US cents. Annual = 10 × monthly ("2 months free").
 */
export const PLAN_IDS = ['free', 'starter', 'growth', 'academy'] as const
export type PlanId = (typeof PLAN_IDS)[number]
export type PaidPlanId = Exclude<PlanId, 'free'>
export type Interval = 'month' | 'year'

export const FEATURES = {
  unlimited_batches: 'Unlimited batches',
  certificate_branding: 'Certificates with your own logo',
  owner_analytics: 'Owner analytics dashboard',
  csv_export: 'CSV export',
  integrations: 'Discord / Slack announcements bot',
  github_automation: 'GitHub App automation',
  custom_domain: 'Custom domain',
  white_label: 'White-label (no CohortDesk branding)',
  api_access: 'API keys for programmatic access',
  priority_support: 'Priority support',
} as const
export type Feature = keyof typeof FEATURES

export type Plan = {
  id: PlanId
  name: string
  monthly: number
  maxStudents: number
  /** null = unlimited */
  maxBatches: number | null
  features: Feature[]
  summary: string
}

const STARTER: Feature[] = ['unlimited_batches', 'certificate_branding']
const GROWTH: Feature[] = [...STARTER, 'owner_analytics', 'csv_export', 'integrations', 'github_automation']
const ACADEMY: Feature[] = [...GROWTH, 'custom_domain', 'white_label', 'api_access', 'priority_support']

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Free',
    monthly: 0,
    maxStudents: 15,
    maxBatches: 1,
    features: [],
    summary: 'Core loop: classes, attendance, assignments, review. CohortDesk branding on certificates.',
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    monthly: 2900,
    maxStudents: 75,
    maxBatches: null,
    features: STARTER,
    summary: 'Unlimited batches, certificates with your logo, email support.',
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    monthly: 7900,
    maxStudents: 300,
    maxBatches: null,
    features: GROWTH,
    summary: 'GitHub App automation, owner dashboard, Discord/Slack bot, CSV export.',
  },
  academy: {
    id: 'academy',
    name: 'Academy',
    monthly: 19900,
    maxStudents: 1000,
    maxBatches: null,
    features: ACADEMY,
    summary: 'Custom domain, white-label, priority support, API access.',
  },
}

export const priceFor = (plan: PaidPlanId, interval: Interval) => (interval === 'year' ? PLANS[plan].monthly * 10 : PLANS[plan].monthly)
export const lookupKey = (plan: PaidPlanId, interval: Interval) => `cohortdesk_${plan}_${interval}`

export function parseLookupKey(key: string | null | undefined): { plan: PaidPlanId; interval: Interval } | null {
  const m = /^cohortdesk_(starter|growth|academy)_(month|year)$/.exec(key ?? '')
  return m ? { plan: m[1] as PaidPlanId, interval: m[2] as Interval } : null
}

/** Subscription statuses that keep the paid plan unlocked (past_due gets a grace period while Stripe retries). */
const LIVE = new Set(['active', 'trialing', 'past_due'])

export type TenantBilling = {
  plan: string
  subscription_status: string | null
  trial_ends_at: string | null
}

/** The plan a tenant can actually use right now. */
export function effectivePlan(t: TenantBilling): Plan {
  if (t.plan !== 'free' && t.plan in PLANS) {
    if (t.subscription_status && LIVE.has(t.subscription_status)) return PLANS[t.plan as PlanId]
    // Local trial (no Stripe subscription yet)
    if (!t.subscription_status && t.trial_ends_at && t.trial_ends_at > new Date().toISOString()) return PLANS[t.plan as PlanId]
  }
  return PLANS.free
}

export const hasFeature = (t: TenantBilling, f: Feature) => effectivePlan(t).features.includes(f)

export function publicCatalog() {
  return PLAN_IDS.map((id) => {
    const p = PLANS[id]
    return {
      id,
      name: p.name,
      prices: { month: p.monthly, year: p.monthly * 10 },
      currency: 'usd',
      limits: { students: p.maxStudents, batches: p.maxBatches },
      features: p.features.map((f) => ({ id: f, label: FEATURES[f] })),
      summary: p.summary,
    }
  })
}
