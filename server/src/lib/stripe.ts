import Stripe from 'stripe'
import { config } from '../config'
import { now, sql } from '../db'
import type { TenantRow } from '../middleware/auth'
import { lookupKey, parseLookupKey, PLANS, priceFor, type Interval, type PaidPlanId } from '../plans'
import { HttpError } from './http'

let client: Stripe | null = null

export function stripe(): Stripe {
  if (!config.stripe.secretKey)
    throw new HttpError(503, 'billing_not_configured', 'Payments are not configured yet. Set STRIPE_SECRET_KEY in server/.env (see README).')
  return (client ??= new Stripe(config.stripe.secretKey, { appInfo: { name: 'CohortDesk' } }))
}

/* -------------------------------------------------------- products & prices */

const priceCache = new Map<string, string>()

/**
 * Find (or lazily create) the recurring Stripe Price for a plan, keyed by `lookup_key`.
 * Run `npm run stripe:setup` once to create them all up front.
 */
export async function ensurePrice(plan: PaidPlanId, interval: Interval): Promise<string> {
  const key = lookupKey(plan, interval)
  const hit = priceCache.get(key)
  if (hit) return hit
  const s = stripe()
  const found = await s.prices.list({ lookup_keys: [key], active: true, limit: 1 })
  if (found.data[0]) {
    priceCache.set(key, found.data[0].id)
    return found.data[0].id
  }
  const productId = `cohortdesk_${plan}`
  try {
    await s.products.retrieve(productId)
  } catch {
    await s.products.create({ id: productId, name: `CohortDesk ${PLANS[plan].name}`, description: PLANS[plan].summary, metadata: { plan } })
  }
  const price = await s.prices.create({
    product: productId,
    currency: 'usd',
    unit_amount: priceFor(plan, interval),
    recurring: { interval },
    lookup_key: key,
    transfer_lookup_key: true,
    metadata: { plan, interval },
  })
  priceCache.set(key, price.id)
  return price.id
}

export async function ensureCustomer(t: TenantRow, email: string): Promise<string> {
  if (t.stripe_customer_id) return t.stripe_customer_id
  const c = await stripe().customers.create({ name: t.name, email, metadata: { tenant_id: t.id } })
  sql.update('tenants', t.id, { stripe_customer_id: c.id })
  return c.id
}

/* --------------------------------------------------------- subscription sync */

const LIVE = new Set(['active', 'trialing', 'past_due'])

type SubLike = {
  id: string
  status: string
  customer: string | { id: string }
  metadata?: Record<string, string> | null
  cancel_at_period_end?: boolean | null
  current_period_end?: number | null
  items: { data: { id?: string; current_period_end?: number | null; price: { lookup_key?: string | null; metadata?: Record<string, string> | null; recurring?: { interval?: string } | null } }[] }
}

/** Mirror a Stripe subscription onto the tenant row. Safe to call repeatedly (webhooks, sync endpoint). */
export function syncSubscription(sub: SubLike, deleted = false) {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id
  const t =
    (sub.metadata?.tenant_id && sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', sub.metadata.tenant_id)) ||
    sql.get<TenantRow>('SELECT * FROM tenants WHERE stripe_customer_id = ?', customerId)
  if (!t) return null

  // An old subscription ending must not wipe out a newer, live one.
  const live = !deleted && LIVE.has(sub.status)
  if (t.stripe_subscription_id && t.stripe_subscription_id !== sub.id && !live) return t.id

  const item = sub.items.data[0]
  const parsed =
    parseLookupKey(item?.price.lookup_key) ??
    (item?.price.metadata?.plan ? { plan: item.price.metadata.plan as PaidPlanId, interval: (item.price.recurring?.interval ?? 'month') as Interval } : null)
  const periodEnd = item?.current_period_end ?? sub.current_period_end ?? null

  sql.update('tenants', t.id, {
    stripe_customer_id: customerId,
    stripe_subscription_id: deleted ? null : sub.id,
    subscription_status: deleted ? 'canceled' : sub.status,
    plan: deleted || !parsed ? 'free' : parsed.plan,
    billing_interval: deleted ? null : (parsed?.interval ?? null),
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: !deleted && !!sub.cancel_at_period_end,
    trial_ends_at: null,
  })
  return t.id
}

/** Handle one verified webhook event. Returns false if it was already processed. */
export function handleStripeEvent(event: { id: string; type: string; data: { object: unknown } }) {
  if (sql.get('SELECT 1 FROM stripe_events WHERE id = ?', event.id)) return false
  const obj = event.data.object as Record<string, unknown>
  switch (event.type) {
    case 'checkout.session.completed': {
      const tenantId = (obj.client_reference_id as string) || (obj.metadata as Record<string, string> | null)?.tenant_id
      if (tenantId && obj.mode === 'subscription')
        sql.update('tenants', tenantId, { stripe_customer_id: obj.customer as string, stripe_subscription_id: obj.subscription as string })
      break
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
      syncSubscription(obj as unknown as SubLike)
      break
    case 'customer.subscription.deleted':
      syncSubscription(obj as unknown as SubLike, true)
      break
    case 'invoice.payment_failed': {
      // Stripe moves the subscription to past_due and emits subscription.updated; we just log here.
      console.warn(`[billing] payment failed for customer ${obj.customer}`)
      break
    }
    default:
      break
  }
  sql.insert('stripe_events', { id: event.id, type: event.type, processed_at: now() })
  return true
}
