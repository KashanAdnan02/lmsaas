import cors from 'cors'
import express, { Router } from 'express'
import helmet from 'helmet'
import { config } from './config'
import { errorHandler, notFoundHandler } from './lib/http'
import { requireAuth, tenantContext } from './middleware/auth'
import { announcementsRouter } from './routes/announcements'
import { assignmentsRouter } from './routes/assignments'
import { authRouter } from './routes/auth'
import { batchesRouter, curriculumRouter, programsRouter, sessionsRouter } from './routes/batches'
import { billingRouter, plansRouter, stripeWebhookRouter } from './routes/billing'
import { certificatesRouter, verifyRouter } from './routes/certificates'
import { dashboardRouter } from './routes/dashboard'
import { feesRouter } from './routes/fees'
import { invitesPublicRouter, peopleRouter } from './routes/people'
import { studentsRouter } from './routes/students'
import { tenantRouter, tenantsRootRouter } from './routes/tenants'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(helmet())
  app.use(cors({ origin: [config.appUrl], credentials: true }))

  // Stripe needs the raw body to verify signatures — mount before express.json().
  app.use('/api/webhooks/stripe', stripeWebhookRouter)
  app.use(express.json({ limit: '1mb' }))

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() })
  })

  // Public
  app.use('/api/auth', authRouter)
  app.use('/api/plans', plansRouter)
  app.use('/api/invites', invitesPublicRouter)
  app.use('/api/certificates/verify', verifyRouter)

  // Everything inside one academy
  const t = Router({ mergeParams: true })
  t.use(tenantContext)
  t.use('/', tenantRouter)
  t.use('/', peopleRouter)
  t.use('/', dashboardRouter)
  t.use('/', curriculumRouter)
  t.use('/', sessionsRouter)
  t.use('/', assignmentsRouter)
  t.use('/students', studentsRouter)
  t.use('/programs', programsRouter)
  t.use('/batches', batchesRouter)
  t.use('/announcements', announcementsRouter)
  t.use('/fees', feesRouter)
  t.use('/certificates', certificatesRouter)
  t.use('/billing', billingRouter)
  app.use('/api/tenants/:tenantId', requireAuth, t)

  // Signed in, no academy selected: list my academies / create one
  app.use('/api/tenants', requireAuth, tenantsRootRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
