/**
 * End-to-end API tests: boots the real app on a random port with an in-memory database.
 * Run: npm test
 */
process.env.DB_PATH = ':memory:'
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret'
delete process.env.STRIPE_SECRET_KEY

import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, describe, test } from 'node:test'
import Stripe from 'stripe'

const { createApp } = await import('../src/app')
const { sql } = await import('../src/db')

let base = ''
let close: () => void

before(async () => {
  const server = createApp().listen(0)
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
  close = () => server.close()
})
after(() => close())

async function call(method: string, path: string, body?: unknown, token?: string, raw?: { body: string; headers: Record<string, string> }) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...raw?.headers },
    body: raw?.body ?? (body ? JSON.stringify(body) : undefined),
  })
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = text
  }
  return { status: res.status, body: json }
}

const ok = (r: { status: number; body: any }, status = 200) => {
  assert.equal(r.status, status, `expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`)
  return r.body
}

const S: Record<string, any> = {}

describe('auth & tenants', () => {
  test('owner signs up and creates an academy', async () => {
    const r = ok(await call('POST', '/auth/signup', { name: 'Kashan Adnan', email: 'owner@test.dev', password: 'password123', academy: { name: 'Code Academy PK' } }), 201)
    S.owner = r.token
    S.tenant = r.memberships[0].tenant.id
    assert.equal(r.memberships[0].role, 'owner')
    assert.equal(r.memberships[0].tenant.plan, 'free')
  })

  test('duplicate signup and bad login are rejected', async () => {
    ok(await call('POST', '/auth/signup', { name: 'X', email: 'OWNER@test.dev', password: 'password123' }), 409)
    ok(await call('POST', '/auth/login', { email: 'owner@test.dev', password: 'nope-nope' }), 401)
    const r = ok(await call('POST', '/auth/login', { email: 'owner@test.dev', password: 'password123' }))
    assert.ok(r.token)
  })

  test('validation errors are structured', async () => {
    const r = await call('POST', '/auth/signup', { email: 'bad', password: '1' })
    assert.equal(r.status, 400)
    assert.equal(r.body.error.code, 'validation_error')
  })

  test('other users cannot see the academy', async () => {
    const r = ok(await call('POST', '/auth/signup', { name: 'Eve', email: 'eve@test.dev', password: 'password123', academy: { name: 'Other' } }), 201)
    S.eve = r.token
    S.eveTenant = r.memberships[0].tenant.id
    ok(await call('GET', `/tenants/${S.tenant}`, undefined, S.eve), 404)
    ok(await call('GET', `/tenants/${S.tenant}/students`, undefined, S.eve), 404)
  })
})

describe('academy setup', () => {
  test('program and batch', async () => {
    S.program = ok(await call('POST', `/tenants/${S.tenant}/programs`, { name: 'MERN Stack', durationWeeks: 24, defaultFee: 120000 }, S.owner), 201).id
    const b = ok(await call('POST', `/tenants/${S.tenant}/batches`, { programId: S.program, name: 'Batch 14', startDate: '2026-09-01', status: 'active' }, S.owner), 201)
    S.batch = b.id
  })

  test('free plan allows only one running batch (402 with upgrade info)', async () => {
    const r = await call('POST', `/tenants/${S.tenant}/batches`, { programId: S.program, name: 'Batch 15' }, S.owner)
    assert.equal(r.status, 402)
    assert.equal(r.body.error.code, 'plan_required')
    assert.equal(r.body.error.details.requiredPlan, 'starter')
  })

  test('invite instructor + mentor, they accept', async () => {
    const inv = ok(await call('POST', `/tenants/${S.tenant}/invites`, { emails: ['hamza@test.dev'], role: 'instructor', batchId: S.batch }, S.owner), 201).data[0]
    assert.match(inv.acceptUrl, /\/invite\?token=/)
    const token = new URL(inv.acceptUrl).searchParams.get('token')!
    const preview = ok(await call('GET', `/invites/${token}`))
    assert.equal(preview.academy.name, 'Code Academy PK')
    assert.equal(preview.accountExists, false)
    S.instructor = ok(await call('POST', `/invites/${token}/accept`, { name: 'Hamza Sheikh', password: 'password123' })).token
    ok(await call('POST', `/invites/${token}/accept`, { name: 'x', password: 'password123' }), 410)

    const m = ok(await call('POST', `/tenants/${S.tenant}/invites`, { email: 'areeba@test.dev', role: 'mentor', batchId: S.batch }, S.owner), 201).data[0]
    S.mentor = ok(await call('POST', `/invites/${new URL(m.acceptUrl).searchParams.get('token')}/accept`, { name: 'Areeba Khan', password: 'password123' })).token
    const members = ok(await call('GET', `/tenants/${S.tenant}/members`, undefined, S.owner)).data
    assert.deepEqual(members.map((x: any) => x.role), ['owner', 'instructor', 'mentor'])
  })

  test('add students; invite link lets them set a password', async () => {
    const r = ok(await call('POST', `/tenants/${S.tenant}/students`, { name: 'Bilal Ahmed', email: 'bilal@test.dev', batchId: S.batch, feeDueDate: '2020-01-01' }, S.owner), 201)
    assert.equal(r.student.enrollments[0].feeTotal, 120000)
    assert.equal(r.student.enrollments[0].feeStatus, 'overdue')
    S.enrollment = r.enrollmentId
    S.bilalId = r.student.id
    // Placeholder account can't be hijacked via plain signup
    ok(await call('POST', '/auth/signup', { name: 'Hacker', email: 'bilal@test.dev', password: 'password123' }), 409)
    S.student = ok(await call('POST', `/invites/${new URL(r.inviteUrl).searchParams.get('token')}/accept`, { name: 'Bilal Ahmed', password: 'password123' })).token

    const imp = ok(
      await call('POST', `/tenants/${S.tenant}/students/import`, { batchId: S.batch, students: Array.from({ length: 13 }, (_, i) => ({ name: `Student ${i}`, email: `s${i}@test.dev` })) }, S.owner),
      201,
    )
    assert.equal(imp.imported, 13)
  })

  test('free plan caps active students at 15', async () => {
    ok(await call('POST', `/tenants/${S.tenant}/students`, { name: 'Fifteen', email: 's15@test.dev', batchId: S.batch }, S.owner), 201)
    const r = await call('POST', `/tenants/${S.tenant}/students`, { name: 'Sixteen', email: 's16@test.dev', batchId: S.batch }, S.owner)
    assert.equal(r.status, 402)
    assert.equal(r.body.error.details.limit, 'students')
  })

  test('students and mentors cannot use owner endpoints', async () => {
    ok(await call('GET', `/tenants/${S.tenant}/students`, undefined, S.student), 403)
    ok(await call('GET', `/tenants/${S.tenant}/fees`, undefined, S.mentor), 403)
    ok(await call('POST', `/tenants/${S.tenant}/billing/checkout`, { plan: 'growth' }, S.instructor), 403)
  })
})

describe('teaching loop', () => {
  test('course outline: modules, lessons, publish, student completes', async () => {
    const mod = ok(await call('POST', `/tenants/${S.tenant}/batches/${S.batch}/modules`, { title: 'Node & Express' }, S.instructor), 201)
    const l1 = ok(await call('POST', `/tenants/${S.tenant}/modules/${mod.id}/lessons`, { title: 'Routing', kind: 'video', published: true }, S.instructor), 201)
    ok(await call('POST', `/tenants/${S.tenant}/modules/${mod.id}/lessons`, { title: 'Draft lesson' }, S.instructor), 201)
    ok(await call('POST', `/tenants/${S.tenant}/batches/${S.batch}/modules`, { title: 'x' }, S.mentor), 403)
    const asStudent = ok(await call('GET', `/tenants/${S.tenant}/batches/${S.batch}/modules`, undefined, S.student)).data
    assert.equal(asStudent[0].lessons.length, 1, 'students only see published lessons')
    ok(await call('POST', `/tenants/${S.tenant}/lessons/${l1.id}/complete`, {}, S.student))
    const again = ok(await call('GET', `/tenants/${S.tenant}/batches/${S.batch}/modules`, undefined, S.student)).data
    assert.equal(again[0].lessons[0].completed, true)
  })

  test('class sessions and attendance', async () => {
    const past = new Date(Date.now() - 2 * 864e5).toISOString()
    const s = ok(await call('POST', `/tenants/${S.tenant}/batches/${S.batch}/sessions`, { title: 'Week 1', startsAt: past, repeatWeeks: 3 }, S.instructor), 201).data
    assert.equal(s.length, 3)
    const roster = ok(await call('GET', `/tenants/${S.tenant}/sessions/${s[0].id}/attendance`, undefined, S.instructor)).data
    assert.equal(roster.length, 15)
    const records = roster.map((r: any, i: number) => ({ studentId: r.studentId, status: i === 0 ? 'late' : i < 12 ? 'present' : 'absent' }))
    const saved = ok(await call('PUT', `/tenants/${S.tenant}/sessions/${s[0].id}/attendance`, { records }, S.instructor))
    assert.equal(saved.present + saved.late + saved.absent, 15)
    ok(await call('PUT', `/tenants/${S.tenant}/sessions/${s[0].id}/attendance`, { records: [{ studentId: 'nobody', status: 'present' }] }, S.instructor), 400)
  })

  test('assignment with rubric → submit → review → resubmit → approve', async () => {
    ok(
      await call('POST', `/tenants/${S.tenant}/assignments`, { batchId: S.batch, title: 'Bad', rubric: [{ name: 'A', weight: 50 }], status: 'published' }, S.instructor),
      400,
    )
    const a = ok(
      await call(
        'POST',
        `/tenants/${S.tenant}/assignments`,
        {
          batchId: S.batch,
          title: 'Todo API with Express',
          dueAt: new Date(Date.now() + 864e5).toISOString(),
          status: 'published',
          rubric: [
            { name: 'Functionality', weight: 40 },
            { name: 'Validation & errors', weight: 25 },
            { name: 'Code structure', weight: 20 },
            { name: 'README & deploy', weight: 15 },
          ],
        },
        S.instructor,
      ),
      201,
    )
    S.assignment = a.id
    const sub = ok(await call('POST', `/tenants/${S.tenant}/assignments/${a.id}/submissions`, { repoUrl: 'https://github.com/b/todo', commitSha: 'a3f9c21' }, S.student), 201)
    ok(await call('POST', `/tenants/${S.tenant}/assignments/${a.id}/submissions`, { repoUrl: 'https://github.com/b/todo' }, S.student), 409)

    const queue = ok(await call('GET', `/tenants/${S.tenant}/reviews/queue`, undefined, S.mentor))
    assert.equal(queue.data.length, 1)
    const detail = ok(await call('GET', `/tenants/${S.tenant}/submissions/${sub.id}`, undefined, S.mentor))
    const scores = detail.rubric.map((c: any, i: number) => ({ criterionId: c.id, level: [2, 1, 2, 1][i] }))
    const r1 = ok(await call('POST', `/tenants/${S.tenant}/submissions/${sub.id}/review`, { scores, feedback: 'Add validation', decision: 'request_changes' }, S.mentor))
    assert.equal(r1.score, 30 + 10 + 15 + 6)
    assert.equal(r1.status, 'changes_requested')

    const sub2 = ok(await call('POST', `/tenants/${S.tenant}/assignments/${a.id}/submissions`, { repoUrl: 'https://github.com/b/todo', note: 'fixed' }, S.student), 201)
    assert.equal(sub2.attempt, 2)
    assert.equal(sub2.status, 'resubmitted')
    const d2 = ok(await call('GET', `/tenants/${S.tenant}/submissions/${sub2.id}`, undefined, S.mentor))
    assert.equal(d2.previousAttempts.length, 1)
    const r2 = ok(
      await call(
        'POST',
        `/tenants/${S.tenant}/submissions/${sub2.id}/review`,
        { scores: d2.rubric.map((c: any, i: number) => ({ criterionId: c.id, level: [3, 2, 3, 2][i] })), feedback: 'Nice', decision: 'approve' },
        S.mentor,
      ),
    )
    assert.equal(r2.score, 40 + 19 + 20 + 11)
    // rubric is locked once scored
    ok(await call('PATCH', `/tenants/${S.tenant}/assignments/${a.id}`, { rubric: [{ name: 'X', weight: 100 }] }, S.instructor), 409)
  })

  test('announcements are scoped to batches', async () => {
    ok(await call('POST', `/tenants/${S.tenant}/announcements`, { batchId: S.batch, title: 'Demo day', body: 'Friday 5pm' }, S.instructor), 201)
    ok(await call('POST', `/tenants/${S.tenant}/announcements`, { title: 'Everyone', body: 'x' }, S.instructor), 403)
    const seen = ok(await call('GET', `/tenants/${S.tenant}/announcements`, undefined, S.student)).data
    assert.equal(seen[0].title, 'Demo day')
  })
})

describe('fees, certificates, dashboards', () => {
  test('record payments and fee status', async () => {
    ok(await call('POST', `/tenants/${S.tenant}/fees/payments`, { enrollmentId: S.enrollment, amount: 999999, method: 'cash' }, S.owner), 400)
    const p = ok(await call('POST', `/tenants/${S.tenant}/fees/payments`, { enrollmentId: S.enrollment, amount: 60000, method: 'bank_transfer', reference: 'TX-1' }, S.owner), 201)
    assert.equal(p.enrollment.feeStatus, 'overdue')
    const p2 = ok(await call('POST', `/tenants/${S.tenant}/fees/payments`, { enrollmentId: S.enrollment, amount: 60000, method: 'cash' }, S.owner), 201)
    assert.equal(p2.enrollment.feeStatus, 'paid')
    const fees = ok(await call('GET', `/tenants/${S.tenant}/fees?status=paid`, undefined, S.owner))
    assert.equal(fees.data.length, 1)
    assert.equal(fees.summary.collected, 120000)
    const mine = ok(await call('GET', `/tenants/${S.tenant}/me/fees`, undefined, S.student))
    assert.equal(mine.payments.length, 2)
  })

  test('certificate issue + public verify (CohortDesk branding on Free)', async () => {
    const c = ok(await call('POST', `/tenants/${S.tenant}/certificates`, { enrollmentId: S.enrollment }, S.owner), 201)
    assert.match(c.code, /^CD-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
    const v = ok(await call('GET', `/certificates/verify/${c.code}`))
    assert.equal(v.valid, true)
    assert.equal(v.certificate.studentName, 'Bilal Ahmed')
    assert.equal(v.branding.poweredBy, 'CohortDesk')
    assert.equal(v.branding.logoUrl, null)
    ok(await call('GET', '/certificates/verify/CD-NOPE-NOPE'), 404)
  })

  test('dashboards per role', async () => {
    const d = ok(await call('GET', `/tenants/${S.tenant}/dashboard`, undefined, S.owner))
    assert.equal(d.usage.maxStudents, 15)
    ok(await call('GET', `/tenants/${S.tenant}/me/teaching`, undefined, S.instructor))
    const sd = ok(await call('GET', `/tenants/${S.tenant}/me/dashboard`, undefined, S.student))
    assert.equal(sd.enrollments[0].batchName, 'Batch 14')
    const pr = ok(await call('GET', `/tenants/${S.tenant}/me/progress`, undefined, S.student))
    assert.equal(pr.grades[0].status, 'approved')
  })

  test('paid features are locked on Free', async () => {
    for (const path of ['/dashboard/analytics', '/students/export.csv', '/fees/export.csv']) {
      const r = await call('GET', `/tenants/${S.tenant}${path}`, undefined, S.owner)
      assert.equal(r.status, 402, path)
    }
    ok(await call('POST', `/tenants/${S.tenant}/api-keys`, { name: 'ci' }, S.owner), 402)
    ok(await call('PATCH', `/tenants/${S.tenant}`, { customDomain: 'learn.example.com' }, S.owner), 402)
  })

  test('billing endpoints say Stripe is not configured (503) instead of crashing', async () => {
    const b = ok(await call('GET', `/tenants/${S.tenant}/billing`, undefined, S.owner))
    assert.equal(b.plan, 'free')
    assert.equal(b.stripeConfigured, false)
    ok(await call('POST', `/tenants/${S.tenant}/billing/checkout`, { plan: 'growth' }, S.owner), 503)
  })
})

describe('stripe webhooks unlock features', () => {
  const stripe = new Stripe('sk_test_placeholder')
  const send = (event: object) => {
    const payload = JSON.stringify(event)
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_secret' })
    return call('POST', '/webhooks/stripe', undefined, undefined, { body: payload, headers: { 'Content-Type': 'application/json', 'Stripe-Signature': sig } })
  }
  const sub = (status: string, plan = 'growth', extra: object = {}) => ({
    id: 'sub_123',
    object: 'subscription',
    status,
    customer: 'cus_123',
    cancel_at_period_end: false,
    metadata: { tenant_id: S.tenant },
    items: { data: [{ id: 'si_1', current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, price: { lookup_key: `cohortdesk_${plan}_month`, recurring: { interval: 'month' } } }] },
    ...extra,
  })

  test('rejects a bad signature', async () => {
    const r = await call('POST', '/webhooks/stripe', undefined, undefined, { body: '{}', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': 't=1,v1=bad' } })
    assert.equal(r.status, 400)
  })

  test('checkout completed + subscription active → Growth features unlock', async () => {
    ok(await send({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { mode: 'subscription', client_reference_id: S.tenant, customer: 'cus_123', subscription: 'sub_123' } } }))
    ok(await send({ id: 'evt_2', type: 'customer.subscription.created', data: { object: sub('active') } }))
    const dup = ok(await send({ id: 'evt_2', type: 'customer.subscription.created', data: { object: sub('active') } }))
    assert.equal(dup.duplicate, true)

    const b = ok(await call('GET', `/tenants/${S.tenant}/billing`, undefined, S.owner))
    assert.equal(b.plan, 'growth')
    assert.equal(b.interval, 'month')
    assert.equal(b.usage.maxStudents, 300)
    ok(await call('GET', `/tenants/${S.tenant}/dashboard/analytics`, undefined, S.owner))
    const csvRes = await call('GET', `/tenants/${S.tenant}/students/export.csv`, undefined, S.owner)
    assert.equal(csvRes.status, 200)
    assert.match(csvRes.body, /^studentName,studentEmail/)
    ok(await call('POST', `/tenants/${S.tenant}/students`, { name: 'Sixteen', email: 's16@test.dev', batchId: S.batch }, S.owner), 201)
    ok(await call('POST', `/tenants/${S.tenant}/batches`, { programId: S.program, name: 'Batch 15' }, S.owner), 201)
    // Academy-only feature still locked on Growth
    ok(await call('POST', `/tenants/${S.tenant}/api-keys`, { name: 'ci' }, S.owner), 402)
  })

  test('upgrade to Academy → API keys work and are tenant-scoped', async () => {
    ok(await send({ id: 'evt_3', type: 'customer.subscription.updated', data: { object: sub('active', 'academy') } }))
    const key = ok(await call('POST', `/tenants/${S.tenant}/api-keys`, { name: 'ci' }, S.owner), 201).key
    assert.match(key, /^cdk_/)
    const list = ok(await call('GET', `/tenants/${S.tenant}/students`, undefined, key))
    assert.ok(list.data.length >= 16)
    ok(await call('GET', `/tenants/${S.eveTenant}/students`, undefined, key), 403)
    const v = ok(await call('PATCH', `/tenants/${S.tenant}`, { customDomain: 'learn.codeacademy.pk', logoUrl: 'https://cdn.example.com/logo.png' }, S.owner))
    assert.equal(v.customDomain, 'learn.codeacademy.pk')
  })

  test('payment failure grace, then cancellation drops back to Free', async () => {
    ok(await send({ id: 'evt_4', type: 'customer.subscription.updated', data: { object: sub('past_due', 'academy') } }))
    assert.equal(ok(await call('GET', `/tenants/${S.tenant}/billing`, undefined, S.owner)).plan, 'academy')
    ok(await send({ id: 'evt_5', type: 'customer.subscription.deleted', data: { object: sub('canceled', 'academy') } }))
    const b = ok(await call('GET', `/tenants/${S.tenant}/billing`, undefined, S.owner))
    assert.equal(b.plan, 'free')
    ok(await call('GET', `/tenants/${S.tenant}/dashboard/analytics`, undefined, S.owner), 402)
    // Existing data is kept; only new over-limit actions are blocked.
    ok(await call('POST', `/tenants/${S.tenant}/students`, { name: 'Seventeen', email: 's17@test.dev', batchId: S.batch }, S.owner), 402)
    const row = sql.get<{ stripe_subscription_id: string | null }>('SELECT stripe_subscription_id FROM tenants WHERE id = ?', S.tenant)
    assert.equal(row?.stripe_subscription_id, null)
  })
})
