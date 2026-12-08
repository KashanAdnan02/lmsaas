# CohortDesk API

Multi-tenant backend for the CohortDesk bootcamp platform: academies (tenants), people & roles, programs/batches, course outline, classes & attendance, assignments with rubric reviews, announcements, tuition fees, certificates, and **Stripe subscriptions that unlock plan features**.

Express 5 · TypeScript · SQLite (built into Node ≥ 22.13, zero setup) · Zod · JWT · Stripe.

## Run it

```bash
cd server
npm install
cp .env.example .env        # then set JWT_SECRET (and Stripe keys, below)
npm run seed                # optional demo academy — password for all: password123
npm run dev                 # http://localhost:4000/api
npm test                    # 23 end-to-end tests on an in-memory DB
```

Demo logins after `npm run seed`: `owner@`, `hamza@` (instructor), `areeba@` (mentor), `bilal@` (student) `cohortdesk.test`.

The React client (`../client`) proxies `/api` → `localhost:4000`, so the client can call `fetch('/api/...')`.

## Stripe subscriptions

1. Get **test** keys at <https://dashboard.stripe.com/test/apikeys> → `STRIPE_SECRET_KEY=sk_test_...` in `.env`.
2. `npm run stripe:setup` creates the products and monthly/annual prices (idempotent, keyed by `lookup_key` like `cohortdesk_growth_month`). It also happens lazily on first checkout.
3. Webhooks locally: install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and run
   `stripe listen --forward-to localhost:4000/api/webhooks/stripe` → copy the `whsec_...` into `STRIPE_WEBHOOK_SECRET`.
   (Without webhooks, the client can call `POST /billing/sync` after returning from Checkout.)
4. Enable the Customer Portal once: <https://dashboard.stripe.com/test/settings/billing/portal>.
5. Pay with test card `4242 4242 4242 4242`, any future date, any CVC.

**Flow:** `POST /billing/checkout {plan, interval}` → redirect to returned `url` → Stripe sends `checkout.session.completed` + `customer.subscription.*` → the tenant's plan updates → gated endpoints unlock. Upgrades/downgrades use `POST /billing/change-plan` (prorated). Failed renewals go `past_due` (features stay on while Stripe retries); a cancelled subscription drops to Free. Data is never deleted on downgrade — only *new* over-limit actions are blocked.

### Plans & what they unlock (`src/plans.ts`)

| | Free | Starter $29 | Growth $79 | Academy $199 |
|---|---|---|---|---|
| Active students | 15 | 75 | 300 | 1,000 |
| Running batches | 1 | ∞ | ∞ | ∞ |
| Core: classes, attendance, assignments, reviews, fees, certificates | ✓ | ✓ | ✓ | ✓ |
| Certificates with your logo | | ✓ | ✓ | ✓ |
| Owner analytics `GET /dashboard/analytics` | | | ✓ | ✓ |
| CSV export `…/export.csv` | | | ✓ | ✓ |
| Discord/Slack announcement bot `PUT /integrations` | | | ✓ | ✓ |
| Custom domain, white-label certificates, API keys | | | | ✓ |

Annual = 10× monthly. A locked feature returns **402** `{ error: { code: "plan_required", details: { feature, currentPlan, requiredPlan } } }`. A limit hit returns 402 with `details.limit` (`students` / `batches`), `used`, `max`. The client can show an upgrade prompt straight from that.

## Auth & tenancy

- `Authorization: Bearer <jwt>` from signup/login, **or** an Academy-plan API key `cdk_...`. Keys act as admin and only within their own academy.
- Every academy route is under `/api/tenants/:tenantId` (the id or slug). Membership is checked on every request, and other academies' data returns 404.
- Roles: `owner`, `admin` (staff) · `instructor`, `mentor` (scoped to the batches they're assigned to) · `student` (their own data only).
- Errors are always `{ error: { code, message, details? } }`.

## Endpoints

Paths below the first block are relative to `/api/tenants/:tenantId`.

**Public / account**
```
POST /api/auth/signup            {name,email,password,academy?:{name,size}}  → {token,user,memberships}
POST /api/auth/login             {email,password}
GET  /api/auth/me     PATCH /api/auth/me {name?,currentPassword?,newPassword?}
GET  /api/plans                  plan catalogue
GET  /api/invites/:token         invite preview      POST /api/invites/:token/accept {name,password}
GET  /api/certificates/verify/:code                   public certificate check
POST /api/webhooks/stripe        Stripe → us (signature verified)
GET  /api/tenants                my academies        POST /api/tenants {name,size?}  create academy
```
**Academy & people** (owner/admin)
```
GET / · PATCH / {name,slug,logoUrl,brandColor,customDomain*}     PUT /integrations {discordWebhookUrl,slackWebhookUrl}*
GET /members?role=&q= · PATCH /members/:userId {role,status} · DELETE /members/:userId
GET /invites · POST /invites {emails[],role,batchId?} · POST /invites/:id/resend · DELETE /invites/:id
GET /api-keys · POST /api-keys {name}* · DELETE /api-keys/:id
```
**Students** (owner/admin)
```
GET /students?batchId=&status=&q= · POST /students {name,email,batchId?,feeTotal?,feeDueDate?} → inviteUrl
POST /students/import {batchId,students[{name,email}]} · GET /students/export.csv*
GET|PATCH|DELETE /students/:id · POST /students/:id/enrollments {batchId} · PATCH /students/enrollments/:enrollmentId {status,feeTotal,feeDueDate}
```
**Programs & batches**
```
GET|POST /programs · PATCH|DELETE /programs/:id
GET|POST /batches · GET|PATCH|DELETE /batches/:id · GET /batches/:id/roster
PUT /batches/:id/staff/:userId {role:instructor|mentor} · DELETE /batches/:id/staff/:userId
```
**Course outline** (instructor of the batch or staff; students see published lessons)
```
GET|POST /batches/:id/modules · PUT /batches/:id/modules/order · PATCH|DELETE /modules/:id
POST /modules/:id/lessons · PATCH|DELETE /lessons/:id · POST|DELETE /lessons/:id/complete (student)
```
**Classes & attendance**
```
GET|POST /batches/:id/sessions {title,startsAt,durationMin,repeatWeeks?} · PATCH|DELETE /sessions/:id
GET /sessions/:id/attendance · PUT /sessions/:id/attendance {records[{studentId,status:present|late|absent|excused}]}
```
**Assignments & reviews**
```
GET|POST /assignments {batchId,title,brief,dueAt,status,rubric[{name,description,weight}] (Σ=100)}
GET|PATCH|DELETE /assignments/:id · GET /assignments/:id/submissions
POST /assignments/:id/submissions {repoUrl,liveUrl,commitSha,note} (student)
GET /reviews/queue?filter=todo|resubmitted|done · GET /submissions/:id
POST /submissions/:id/review {scores[{criterionId,level 0-3}],feedback,decision:approve|request_changes}
```
**Announcements, fees, certificates**
```
GET|POST /announcements · PATCH|DELETE /announcements/:id
GET /fees?status=paid|partial|due|overdue|outstanding · GET /fees/export.csv* · GET|POST /fees/payments · DELETE /fees/payments/:id
GET|POST /certificates {enrollmentId,force?} · POST /certificates/:id/revoke
```
**Dashboards**
```
GET /dashboard (owner) · GET /dashboard/analytics* · GET /me/teaching (instructor/mentor)
GET /me/dashboard · GET /me/progress · GET /me/fees (student)
```
**Billing** (owner; admins can read)
```
GET /billing · POST /billing/checkout {plan,interval} · POST /billing/sync {sessionId?}
POST /billing/change-plan {plan|free,interval} · POST /billing/cancel · POST /billing/resume
POST /billing/portal · GET /billing/invoices
```
`*` = needs a paid plan.

## Notes for production

- SQLite is fine for a single server. To scale out, port `src/db.ts` to Postgres; the SQL is standard apart from `json_group_array` and `julianday`.
- There is no email sender: invite and "add student" responses return the accept link. Plug in Resend, Postmark or similar in `createInvite`.
- Put a rate limiter (for example `express-rate-limit`) in front of `/api/auth/*`.
- Tuition fees are recorded by staff. To let students pay their academy by card, add Stripe Connect so that money goes to the academy, not the platform.
