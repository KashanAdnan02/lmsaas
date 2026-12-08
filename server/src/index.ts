import { createApp } from './app'
import { config } from './config'

const app = createApp()

app.listen(config.port, () => {
  console.log(`CohortDesk API on http://localhost:${config.port}/api  (db: ${config.dbPath})`)
  if (!config.stripe.secretKey) console.log('  ! STRIPE_SECRET_KEY not set — billing endpoints return 503 until it is.')
})
