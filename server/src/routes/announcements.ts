import { Router } from 'express'
import { z } from 'zod'
import { id, now, sql } from '../db'
import { assertTeach, inList, visibleBatchIds } from '../lib/access'
import { forbidden, must, parse, zId } from '../lib/http'
import { allow, isStaff, type TenantRow } from '../middleware/auth'
import { hasFeature } from '../plans'

export const announcementsRouter = Router({ mergeParams: true })

/** Post to Discord/Slack (Growth+). Fire-and-forget; failures are logged, never block the request. */
async function broadcast(t: TenantRow, title: string, body: string, batchName: string | null) {
  if (!hasFeature(t, 'integrations')) return
  const heading = `📣 ${batchName ? `[${batchName}] ` : ''}${title}`
  const jobs: Promise<unknown>[] = []
  if (t.discord_webhook_url)
    jobs.push(fetch(t.discord_webhook_url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: `**${heading}**\n${body}`.slice(0, 2000) }) }))
  if (t.slack_webhook_url)
    jobs.push(fetch(t.slack_webhook_url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `*${heading}*\n${body}` }) }))
  const results = await Promise.allSettled(jobs)
  results.forEach((r) => r.status === 'rejected' && console.warn('[integrations] webhook failed:', r.reason))
}

const SELECT = /* sql */ `
  SELECT an.id, an.batch_id AS batchId, b.name AS batchName, an.title, an.body, an.pinned, an.created_at AS createdAt,
         an.author_id AS authorId, u.name AS authorName
  FROM announcements an LEFT JOIN batches b ON b.id = an.batch_id LEFT JOIN users u ON u.id = an.author_id`

/** Announcements the caller can see: academy-wide ones + those for their batches. */
announcementsRouter.get('/', (req, res) => {
  const ctx = req.ctx!
  const q = parse(z.object({ batchId: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).optional() }), req.query)
  const ids = visibleBatchIds(ctx)
  const rows = sql.all(
    `${SELECT} WHERE an.tenant_id = ? AND (an.batch_id IS NULL OR an.batch_id IN (${inList(ids)})) AND (? IS NULL OR an.batch_id = ?)
     ORDER BY an.pinned DESC, an.created_at DESC LIMIT ?`,
    ctx.tenant.id,
    ...ids,
    q.batchId,
    q.batchId,
    q.limit ?? 50,
  )
  res.json({ data: rows.map((r) => ({ ...r, pinned: !!r.pinned })) })
})

announcementsRouter.post('/', allow('owner', 'admin', 'instructor'), (req, res) => {
  const ctx = req.ctx!
  const b = parse(
    z.object({ batchId: zId.nullable().optional(), title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(20_000), pinned: z.boolean().optional() }),
    req.body,
  )
  if (b.batchId) assertTeach(ctx, b.batchId)
  else if (!isStaff(ctx)) throw forbidden('Only academy admins can post to everyone — pick a batch')
  const aid = id()
  sql.insert('announcements', { id: aid, tenant_id: ctx.tenant.id, batch_id: b.batchId, author_id: ctx.userId, title: b.title, body: b.body, pinned: b.pinned ?? false, created_at: now() })
  const row = sql.get<{ batchName: string | null }>(`${SELECT} WHERE an.id = ?`, aid)!
  void broadcast(ctx.tenant, b.title, b.body, row.batchName)
  res.status(201).json({ ...row, pinned: !!b.pinned })
})

function load(ctx: NonNullable<Express.Request['ctx']>, aid: string) {
  const a = must(sql.get<{ id: string; batch_id: string | null; author_id: string }>('SELECT id, batch_id, author_id FROM announcements WHERE id = ? AND tenant_id = ?', aid, ctx.tenant.id), 'Announcement')
  if (!isStaff(ctx) && a.author_id !== ctx.userId) throw forbidden('You can only change your own announcements')
  return a
}

announcementsRouter.patch('/:announcementId', allow('owner', 'admin', 'instructor'), (req, res) => {
  const a = load(req.ctx!, req.params.announcementId as string)
  const b = parse(z.object({ title: z.string().trim().min(1).max(200).optional(), body: z.string().trim().min(1).max(20_000).optional(), pinned: z.boolean().optional() }), req.body)
  sql.update('announcements', a.id, b)
  res.json({ ok: true })
})

announcementsRouter.delete('/:announcementId', allow('owner', 'admin', 'instructor'), (req, res) => {
  const a = load(req.ctx!, req.params.announcementId as string)
  sql.run('DELETE FROM announcements WHERE id = ?', a.id)
  res.status(204).end()
})
