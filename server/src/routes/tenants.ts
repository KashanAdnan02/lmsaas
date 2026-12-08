import { Router } from 'express'
import { z } from 'zod'
import { config } from '../config'
import { id, now, sql, tx } from '../db'
import { randomToken, sha256, slugify } from '../lib/auth'
import { conflict, must, parse } from '../lib/http'
import { allow, needFeature, STAFF, type TenantRow } from '../middleware/auth'
import { effectivePlan } from '../plans'

/* ------------------------------------------------------------------ helpers */

export function createTenant(ownerId: string, input: { name: string; slug?: string; size?: string }) {
  return tx(() => {
    const base = slugify(input.slug || input.name)
    let slug = base
    for (let i = 2; sql.get('SELECT 1 FROM tenants WHERE slug = ?', slug); i++) slug = `${base}-${i}`
    const tid = id()
    const trialEnds = config.trialDays > 0 ? new Date(Date.now() + config.trialDays * 864e5).toISOString() : null
    sql.insert('tenants', {
      id: tid,
      name: input.name,
      slug,
      size: input.size,
      plan: trialEnds ? 'growth' : 'free',
      trial_ends_at: trialEnds,
      created_at: now(),
    })
    sql.insert('memberships', { id: id(), tenant_id: tid, user_id: ownerId, role: 'owner', created_at: now() })
    return tid
  })
}

export function tenantSummary(tenantId: string) {
  const t = sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', tenantId)!
  const plan = effectivePlan(t)
  return { id: t.id, name: t.name, slug: t.slug, logoUrl: t.logo_url, plan: plan.id, features: plan.features }
}

function tenantDetail(t: TenantRow, includePrivate: boolean) {
  const plan = effectivePlan(t)
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    size: t.size,
    logoUrl: t.logo_url,
    brandColor: t.brand_color,
    customDomain: t.custom_domain,
    plan: plan.id,
    features: plan.features,
    limits: { students: plan.maxStudents, batches: plan.maxBatches },
    createdAt: t.created_at,
    ...(includePrivate && {
      integrations: { discordWebhookUrl: t.discord_webhook_url, slackWebhookUrl: t.slack_webhook_url },
    }),
  }
}

/* --------------------------------------------- /api/tenants (no tenant yet) */

export const tenantsRootRouter = Router()

tenantsRootRouter.get('/', (req, res) => {
  const rows = sql.all<{ tenant_id: string; role: string }>("SELECT tenant_id, role FROM memberships WHERE user_id = ? AND status = 'active'", req.user!.id)
  res.json({ data: rows.map((r) => ({ role: r.role, ...tenantSummary(r.tenant_id) })) })
})

/** Create academy — the caller becomes its owner. */
tenantsRootRouter.post('/', (req, res) => {
  const body = parse(z.object({ name: z.string().trim().min(2).max(120), slug: z.string().max(48).optional(), size: z.string().max(40).optional() }), req.body)
  const tid = createTenant(req.user!.id, body)
  res.status(201).json(tenantDetail(sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', tid)!, true))
})

/* ------------------------------------- /api/tenants/:tenantId (in tenant) */

export const tenantRouter = Router({ mergeParams: true })

tenantRouter.get('/', (req, res) => {
  const ctx = req.ctx!
  res.json({ ...tenantDetail(ctx.tenant, STAFF.includes(ctx.role)), role: ctx.role })
})

tenantRouter.patch('/', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const body = parse(
    z.object({
      name: z.string().trim().min(2).max(120).optional(),
      slug: z.string().trim().min(2).max(48).optional(),
      size: z.string().max(40).optional(),
      logoUrl: z.url().nullable().optional(),
      brandColor: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .nullable()
        .optional(),
      customDomain: z
        .string()
        .regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i, 'Not a valid domain')
        .nullable()
        .optional(),
    }),
    req.body,
  )
  if (body.customDomain && !ctx.plan.features.includes('custom_domain')) throw needFeature('custom_domain', ctx.plan)
  if (body.slug) {
    const s = slugify(body.slug)
    if (sql.get('SELECT 1 FROM tenants WHERE slug = ? AND id != ?', s, ctx.tenant.id)) throw conflict('That URL is taken')
    body.slug = s
  }
  sql.update('tenants', ctx.tenant.id, {
    name: body.name,
    slug: body.slug,
    size: body.size,
    logo_url: body.logoUrl,
    brand_color: body.brandColor,
    custom_domain: body.customDomain?.toLowerCase() ?? body.customDomain,
  })
  res.json(tenantDetail(sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', ctx.tenant.id)!, true))
})

/** Discord / Slack webhooks for the announcements bot (Growth+). */
tenantRouter.put('/integrations', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  const body = parse(
    z.object({
      discordWebhookUrl: z
        .url()
        .refine((u) => /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(u), 'Must be a Discord webhook URL')
        .nullable()
        .optional(),
      slackWebhookUrl: z
        .url()
        .refine((u) => u.startsWith('https://hooks.slack.com/'), 'Must be a Slack incoming-webhook URL')
        .nullable()
        .optional(),
    }),
    req.body,
  )
  if ((body.discordWebhookUrl || body.slackWebhookUrl) && !ctx.plan.features.includes('integrations')) throw needFeature('integrations', ctx.plan)
  sql.update('tenants', ctx.tenant.id, { discord_webhook_url: body.discordWebhookUrl, slack_webhook_url: body.slackWebhookUrl })
  const t = sql.get<TenantRow>('SELECT * FROM tenants WHERE id = ?', ctx.tenant.id)!
  res.json({ discordWebhookUrl: t.discord_webhook_url, slackWebhookUrl: t.slack_webhook_url })
})

/* ----------------------------------------------------- API keys (Academy) */

tenantRouter.get('/api-keys', allow('owner', 'admin'), (req, res) => {
  const rows = sql.all('SELECT id, name, prefix, last_used_at AS lastUsedAt, created_at AS createdAt FROM api_keys WHERE tenant_id = ? ORDER BY created_at DESC', req.ctx!.tenant.id)
  res.json({ data: rows })
})

tenantRouter.post('/api-keys', allow('owner', 'admin'), (req, res) => {
  const ctx = req.ctx!
  if (!ctx.plan.features.includes('api_access')) throw needFeature('api_access', ctx.plan)
  if (ctx.viaApiKey) throw conflict('API keys cannot create other API keys')
  const body = parse(z.object({ name: z.string().trim().min(1).max(80) }), req.body)
  const secret = `cdk_${randomToken(30)}`
  const kid = id()
  sql.insert('api_keys', { id: kid, tenant_id: ctx.tenant.id, name: body.name, prefix: secret.slice(0, 10), key_hash: sha256(secret), created_by: ctx.userId, created_at: now() })
  // The secret is shown exactly once.
  res.status(201).json({ id: kid, name: body.name, key: secret })
})

tenantRouter.delete('/api-keys/:keyId', allow('owner', 'admin'), (req, res) => {
  must(sql.get('SELECT 1 FROM api_keys WHERE id = ? AND tenant_id = ?', req.params.keyId, req.ctx!.tenant.id), 'API key')
  sql.run('DELETE FROM api_keys WHERE id = ?', req.params.keyId)
  res.status(204).end()
})
