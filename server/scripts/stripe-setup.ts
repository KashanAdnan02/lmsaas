/** Creates the CohortDesk products + monthly/annual prices in your Stripe account (idempotent). */
import { ensurePrice } from '../src/lib/stripe'
import { PLANS, priceFor, type Interval, type PaidPlanId } from '../src/plans'

for (const plan of ['starter', 'growth', 'academy'] as PaidPlanId[]) {
  for (const interval of ['month', 'year'] as Interval[]) {
    const id = await ensurePrice(plan, interval)
    console.log(`${PLANS[plan].name.padEnd(8)} ${interval.padEnd(5)} $${(priceFor(plan, interval) / 100).toFixed(2).padStart(8)}  ${id}`)
  }
}
console.log('\nDone. Enable the Customer Portal at https://dashboard.stripe.com/test/settings/billing/portal')
