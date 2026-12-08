import express, { Router } from 'express'
import Stripe from 'stripe'
import { z } from 'zod'
import { config } from '../config'
import { sql } from '../db'
import { activeStudentCount, liveBatchCount } from '../lib/access'
import { badRequest, conflict, HttpError, parse } from '../lib/http'
import { ensureCustomer, ensurePrice, handleStripeEvent, stripe, syncSubscription } from '../lib/stripe'
import { allow, type TenantRow } from '../middleware/auth'
import { effectivePlan, FEATURES, PLANS, publicCatalog, type PaidPlanId } from '../plans'

/* ===================================== tenant-scoped: /api/tenants/:id/billing */

export const billingRouter = Router({ mergeParams: true })
const reload = (tid: string) => sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', tid)!

function summary(t: TenantRow) {
  const plan = effectivePlan(t)
  return {
    plan: plan.id,
    planName: plan.name,
    /** What is stored vs. what is usable — differ when a payment lapsed. */
    subscribedPlan: t.plan,
    interval: t.billing_interval,
    status: t.subscription_status ?? (t.trial_ends_at ? 'local_trial' : 'none'),
    currentPeriodEnd: t.current_period_end,
    cancelAtPeriodEnd: !!t.cancel_at_period_end,
    trialEndsAt: t.trial_ends_at,
    hasPaymentMethod: !!t.stripe_customer_id,
    usage: {
      activeStudents: activeStudentCount(t.id),
      maxStudents: plan.maxStudents,
      liveBatches: liveBatchCount(t.id),
      maxBatches: plan.maxBatches,
    },
    features: Object.entries(FEATURES).map(([id, label]) => ({ id, label, enabled: plan.features.includes(id as keyof typeof FEATURES) })),
    plans: publicCatalog(),
    stripeConfigured: !!config.stripe.secretKey,
  }
}

billingRouter.get('/', allow('owner', 'admin'), (req, res) => {
  res.json(summary(req.ctx!.tenant))
})

const zTarget = z.object({ plan: z.enum(['starter', 'growth', 'academy']), interval: z.enum(['month', 'year']).default('month') })

/** Start a Stripe Checkout for a new subscription. Returns a URL to redirect the browser to. */
billingRouter.post('/checkout', allow('owner'), async (req, res) => {
  const ctx = req.ctx!
  const b = parse(zTarget, req.body)
  const t = ctx.tenant
  if (t.stripe_subscription_id && t.subscription_status && !['canceled', 'incomplete_expired'].includes(t.subscription_status))
    throw conflict('This academy already has a subscription — use change-plan instead')
  const s = stripe()
  const [price, customer] = await Promise.all([ensurePrice(b.plan, b.interval), ensureCustomer(t, req.user!.email)])
  const session = await s.checkout.sessions.create({
    mode: 'subscription',
    customer,
    client_reference_id: t.id,
    line_items: [{ price, quantity: 1 }],
    allow_promotion_codes: true,
    billing_address_collection: 'auto',
    metadata: { tenant_id: t.id },
    subscription_data: { metadata: { tenant_id: t.id } },
    success_url: `${config.appUrl}/owner/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.appUrl}/owner/billing?checkout=cancelled`,
  })
  res.json({ url: session.url, sessionId: session.id })
})

/**
 * Pull the latest subscription state from Stripe right away (e.g. on the Checkout success page),
 * so the app works even before webhooks arrive — or locally without the Stripe CLI.
 */
billingRouter.post('/sync', allow('owner', 'admin'), async (req, res) => {
  const ctx = req.ctx!
  const b = parse(z.object({ sessionId: z.string().optional() }), req.body)
  const s = stripe()
  let subId = ctx.tenant.stripe_subscription_id
  if (b.sessionId) {
    const cs = await s.checkout.sessions.retrieve(b.sessionId)
    if (cs.client_reference_id !== ctx.tenant.id) throw badRequest('That checkout session belongs to another academy')
    subId = typeof cs.subscription === 'string' ? cs.subscription : (cs.subscription?.id ?? null)
  }
  if (!subId && ctx.tenant.stripe_customer_id) {
    const list = await s.subscriptions.list({ customer: ctx.tenant.stripe_customer_id, status: 'all', limit: 1 })
    subId = list.data[0]?.id ?? null
  }
  if (subId) {
    const sub = await s.subscriptions.retrieve(subId)
    syncSubscription(sub as never, sub.status === 'canceled')
  }
  res.json(summary(reload(ctx.tenant.id)))
})

/** Upgrade / downgrade / switch monthly↔annual on an existing subscription (prorated). plan "free" cancels at period end. */
billingRouter.post('/change-plan', allow('owner'), async (req, res) => {
  const ctx = req.ctx!
  const b = parse(z.object({ plan: z.enum(['free', 'starter', 'growth', 'academy']), interval: z.enum(['month', 'year']).default('month') }), req.body)
  const t = ctx.tenant
  if (!t.stripe_subscription_id) {
    if (b.plan === 'free') throw conflict('You are already on the Free plan')
    throw new HttpError(409, 'no_subscription', 'No active subscription — start one with /billing/checkout')
  }
  if (b.plan !== 'free') {
    const target = PLANS[b.plan]
    const used = activeStudentCount(t.id)
    if (used > target.maxStudents) throw conflict(`You have ${used} active students; ${target.name} allows ${target.maxStudents}.`)
  } else {
    const used = activeStudentCount(t.id)
    if (used > PLANS.free.maxStudents) throw conflict(`You have ${used} active students; Free allows ${PLANS.free.maxStudents}. Remove students before downgrading.`)
  }
  const s = stripe()
  let sub: Stripe.Subscription
  if (b.plan === 'free') {
    sub = await s.subscriptions.update(t.stripe_subscription_id, { cancel_at_period_end: true })
  } else {
    const current = await s.subscriptions.retrieve(t.stripe_subscription_id)
    const price = await ensurePrice(b.plan as PaidPlanId, b.interval)
    sub = await s.subscriptions.update(t.stripe_subscription_id, {
      items: [{ id: current.items.data[0].id, price }],
      proration_behavior: 'always_invoice',
      payment_behavior: 'error_if_incomplete',
      cancel_at_period_end: false,
      metadata: { tenant_id: t.id },
    })
  }
  syncSubscription(sub as never)
  res.json(summary(reload(t.id)))
})

billingRouter.post('/cancel', allow('owner'), async (req, res) => {
  const t = req.ctx!.tenant
  if (!t.stripe_subscription_id) throw conflict('No active subscription')
  syncSubscription((await stripe().subscriptions.update(t.stripe_subscription_id, { cancel_at_period_end: true })) as never)
  res.json(summary(reload(t.id)))
})

billingRouter.post('/resume', allow('owner'), async (req, res) => {
  const t = req.ctx!.tenant
  if (!t.stripe_subscription_id) throw conflict('No subscription to resume')
  syncSubscription((await stripe().subscriptions.update(t.stripe_subscription_id, { cancel_at_period_end: false })) as never)
  res.json(summary(reload(t.id)))
})

/** Stripe-hosted page to update the card, download invoices, or cancel. */
billingRouter.post('/portal', allow('owner'), async (req, res) => {
  const t = req.ctx!.tenant
  const customer = await ensureCustomer(t, req.user!.email)
  const session = await stripe().billingPortal.sessions.create({ customer, return_url: `${config.appUrl}/owner/billing` })
  res.json({ url: session.url })
})

billingRouter.get('/invoices', allow('owner', 'admin'), async (req, res) => {
  const t = req.ctx!.tenant
  if (!t.stripe_customer_id) {
    res.json({ data: [] })
    return
  }
  const list = await stripe().invoices.list({ customer: t.stripe_customer_id, limit: 24 })
  res.json({
    data: list.data.map((i) => ({
      id: i.id,
      number: i.number,
      date: new Date(i.created * 1000).toISOString(),
      description: i.lines.data[0]?.description ?? null,
      amount: i.total,
      currency: i.currency,
      status: i.status,
      hostedUrl: i.hosted_invoice_url,
      pdfUrl: i.invoice_pdf,
    })),
  })
})

/* ====================================================== /api/webhooks/stripe */

export const stripeWebhookRouter = Router()

stripeWebhookRouter.post('/', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  if (!config.stripe.webhookSecret) {
    res.status(503).json({ error: { code: 'billing_not_configured', message: 'STRIPE_WEBHOOK_SECRET is not set' } })
    return
  }
  let event: Stripe.Event
  try {
    // Signature verification needs no API key, so a placeholder is fine when only the webhook secret is set.
    const verifier = config.stripe.secretKey ? stripe() : new Stripe('sk_test_placeholder')
    event = verifier.webhooks.constructEvent(req.body as Buffer, String(req.headers['stripe-signature'] ?? ''), config.stripe.webhookSecret)
  } catch (e) {
    res.status(400).json({ error: { code: 'bad_signature', message: (e as Error).message } })
    return
  }
  const processed = handleStripeEvent(event)
  res.json({ received: true, duplicate: !processed })
})

/* ========================================================= public catalogue */

export const plansRouter = Router()
plansRouter.get('/', (_req, res) => {
  res.json({ data: publicCatalog() })
})
