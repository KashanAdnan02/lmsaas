/**
 * Seeds a demo academy that matches the designs (MERN Stack · Batch 14).
 * Everyone's password: password123
 *   owner@cohortdesk.test · hamza@cohortdesk.test · areeba@cohortdesk.test · bilal@cohortdesk.test
 * Usage: npm run seed   (refuses to run if the owner already exists)
 */
import type { AddressInfo } from 'node:net'
import { createApp } from '../src/app'
import { sql } from '../src/db'

const PW = 'password123'
const server = createApp().listen(0)
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function api(method: string, path: string, body?: unknown, token?: string): Promise<any> {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`)
  return json
}
const tokenOf = (url: string) => new URL(url).searchParams.get('token')!

try {
  if (sql.get('SELECT 1 FROM users WHERE email = ?', 'owner@cohortdesk.test')) {
    console.log('Demo data already exists — delete the database file to reseed.')
    process.exit(0)
  }
  const owner = await api('POST', '/auth/signup', { name: 'Kashan Adnan', email: 'owner@cohortdesk.test', password: PW, academy: { name: 'Code Academy PK', size: '50-200' } })
  const O = owner.token
  const T = `/tenants/${owner.memberships[0].tenant.id}`
  // Demo academy gets 30 days of Growth so every screen has data (a real one starts on Free).
  sql.run("UPDATE tenants SET plan = 'growth', trial_ends_at = ? WHERE id = ?", new Date(Date.now() + 30 * 864e5).toISOString(), owner.memberships[0].tenant.id)

  const program = await api('POST', `${T}/programs`, { name: 'MERN Stack', durationWeeks: 24, defaultFee: 120000 }, O)
  const batch = await api('POST', `${T}/batches`, { programId: program.id, name: 'Batch 14', startDate: '2026-09-01', endDate: '2027-02-15', schedule: 'Mon/Wed/Fri 7–9 PM', status: 'active' }, O)
  await api('POST', `${T}/batches`, { programId: program.id, name: 'Batch 15', startDate: '2027-01-10', status: 'upcoming' }, O)

  const [ins] = (await api('POST', `${T}/invites`, { emails: ['hamza@cohortdesk.test'], role: 'instructor', batchId: batch.id }, O)).data
  const H = (await api('POST', `/invites/${tokenOf(ins.acceptUrl)}/accept`, { name: 'Hamza Sheikh', password: PW })).token
  const [men] = (await api('POST', `${T}/invites`, { emails: ['areeba@cohortdesk.test'], role: 'mentor', batchId: batch.id }, O)).data
  const A = (await api('POST', `/invites/${tokenOf(men.acceptUrl)}/accept`, { name: 'Areeba Khan', password: PW })).token

  const names = ['Bilal Ahmed', 'Ayesha Noor', 'Ali Raza', 'Zainab Hussain', 'Hira Shah', 'Rehan Malik', 'Noor Fatima', 'Taha Mirza']
  const students: { token: string; enrollmentId: string; name: string }[] = []
  for (const [i, name] of names.entries()) {
    const email = i === 0 ? 'bilal@cohortdesk.test' : `${name.split(' ')[0].toLowerCase()}@cohortdesk.test`
    const r = await api('POST', `${T}/students`, { name, email, batchId: batch.id, feeDueDate: i % 3 === 2 ? '2026-11-01' : '2026-12-15' }, O)
    const s = await api('POST', `/invites/${tokenOf(r.inviteUrl)}/accept`, { name, password: PW })
    students.push({ token: s.token, enrollmentId: r.enrollmentId, name })
    if (i % 3 !== 2) await api('POST', `${T}/fees/payments`, { enrollmentId: r.enrollmentId, amount: i % 2 ? 120000 : 60000, method: i % 2 ? 'bank_transfer' : 'cash' }, O)
  }

  // Outline
  const outline: [string, string[]][] = [
    ['JavaScript foundations', ['Values, types & operators', 'Functions & closures', 'Async: promises & await']],
    ['Node & Express', ['Routing & middleware', 'REST design', 'Validation & error handling']],
    ['React', ['Components & props', 'State & effects', 'Data fetching']],
  ]
  let firstLesson = ''
  for (const [title, lessons] of outline) {
    const m = await api('POST', `${T}/batches/${batch.id}/modules`, { title }, H)
    for (const l of lessons) {
      const x = await api('POST', `${T}/modules/${m.id}/lessons`, { title: l, kind: 'lesson', published: title !== 'React' }, H)
      firstLesson ||= x.id
    }
  }
  await api('POST', `${T}/lessons/${firstLesson}/complete`, {}, students[0].token)

  // Classes: 6 past (with attendance) + 6 upcoming
  const start = new Date(Date.now() - 6 * 2 * 864e5)
  start.setUTCHours(14, 0, 0, 0)
  const sessions = (await api('POST', `${T}/batches/${batch.id}/sessions`, { title: 'Live class', startsAt: start.toISOString(), repeatWeeks: 1 }, H)).data
  for (let i = 1; i < 12; i++) {
    const d = new Date(start.getTime() + i * 2 * 864e5)
    sessions.push(...(await api('POST', `${T}/batches/${batch.id}/sessions`, { title: `Live class ${i + 1}`, startsAt: d.toISOString() }, H)).data)
  }
  for (const s of sessions.filter((x: { startsAt: string }) => x.startsAt < new Date().toISOString())) {
    const roster = (await api('GET', `${T}/sessions/${s.id}/attendance`, undefined, H)).data
    const statuses = ['present', 'present', 'present', 'late', 'present', 'absent', 'present', 'excused']
    await api('PUT', `${T}/sessions/${s.id}/attendance`, { records: roster.map((r: { studentId: string }, i: number) => ({ studentId: r.studentId, status: statuses[(i + s.startsAt.length) % 8] })) }, H)
  }

  // Assignments + submissions
  const rubric = [
    { name: 'Functionality', description: 'All CRUD routes work and return correct status codes', weight: 40 },
    { name: 'Validation & errors', description: 'Rejects bad input; JSON errors and 404s', weight: 25 },
    { name: 'Code structure', description: 'Routes, controllers and models are separated', weight: 20 },
    { name: 'README & deploy', description: 'Setup steps are clear; live URL responds', weight: 15 },
  ]
  const todo = await api('POST', `${T}/assignments`, { batchId: batch.id, title: 'Todo API with Express', brief: 'Build a REST API for todos.', dueAt: new Date(Date.now() - 3 * 864e5).toISOString(), status: 'published', rubric }, H)
  const react = await api(
    'POST',
    `${T}/assignments`,
    { batchId: batch.id, title: 'React components & props', dueAt: new Date(Date.now() + 4 * 864e5).toISOString(), status: 'published', rubric: [{ name: 'Components', weight: 60 }, { name: 'Styling', weight: 40 }] },
    H,
  )
  for (const [i, s] of students.entries()) {
    const sub = await api('POST', `${T}/assignments/${todo.id}/submissions`, { repoUrl: `https://github.com/demo/todo-api-${i}`, commitSha: 'a3f9c21', note: 'Ready for review' }, s.token)
    if (i < 4) {
      const d = await api('GET', `${T}/submissions/${sub.id}`, undefined, A)
      await api('POST', `${T}/submissions/${sub.id}/review`, { scores: d.rubric.map((c: { id: string }) => ({ criterionId: c.id, level: i === 1 ? 1 : 3 })), feedback: i === 1 ? 'Add validation and a JSON 404 handler.' : 'Great work.', decision: i === 1 ? 'request_changes' : 'approve' }, A)
    }
    if (i === 1) await api('POST', `${T}/assignments/${todo.id}/submissions`, { repoUrl: 'https://github.com/ayeshanoor/todo-api', commitSha: 'a3f9c21', note: 'Fixed the missing validation on POST /todos and added the 404 route.' }, s.token)
    if (i >= 4) await api('POST', `${T}/assignments/${react.id}/submissions`, { repoUrl: `https://github.com/demo/react-${i}` }, s.token)
  }

  await api('POST', `${T}/announcements`, { batchId: batch.id, title: 'Demo day moved to Friday', body: 'We will present final projects on Friday at 5 PM. Bring your laptops charged.', pinned: true }, H)
  await api('POST', `${T}/announcements`, { title: 'Holiday on Monday', body: 'No class on Monday. Recordings will be shared.' }, O)

  console.log('Seeded demo academy "Code Academy PK". Sign in with (password: password123):')
  for (const e of ['owner', 'hamza', 'areeba', 'bilal']) console.log(`  ${e}@cohortdesk.test`)
} finally {
  server.close()
}
