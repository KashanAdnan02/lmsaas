function num(v: string | undefined, d: number) {
  const n = Number(v)
  return Number.isFinite(n) && v !== '' && v !== undefined ? n : d
}

const env = process.env

export const config = {
  env: env.NODE_ENV ?? 'development',
  port: num(env.PORT, 4000),
  dbPath: env.DB_PATH ?? 'data/cohortdesk.db',
  jwtSecret: env.JWT_SECRET ?? 'dev-only-secret-change-me',
  jwtExpiresIn: env.JWT_EXPIRES_IN ?? '7d',
  /** Where the React client runs — used for CORS and for Stripe/invite redirect links. */
  appUrl: (env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY ?? '',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? '',
  },
  /** Days a new academy gets the trial plan for before falling back to Free. 0 disables trials. */
  trialDays: num(env.TRIAL_DAYS, 0),
}

if (config.env === 'production' && config.jwtSecret === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET must be set in production')
}
