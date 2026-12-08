import type { ErrorRequestHandler, RequestHandler } from 'express'
import { z, ZodError, type ZodType } from 'zod'

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, 'bad_request', msg, details)
export const unauthorized = (msg = 'Sign in required') => new HttpError(401, 'unauthorized', msg)
export const forbidden = (msg = 'You do not have access to this') => new HttpError(403, 'forbidden', msg)
export const notFound = (what = 'Resource') => new HttpError(404, 'not_found', `${what} not found`)
export const conflict = (msg: string) => new HttpError(409, 'conflict', msg)
/** 402 — the action needs a higher plan. The client can show an upgrade prompt from `details`. */
export const paymentRequired = (msg: string, details?: unknown) => new HttpError(402, 'plan_required', msg, details)

export function parse<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data ?? {})
}

export function must<T>(v: T | undefined | null, what = 'Resource'): T {
  if (v === undefined || v === null) throw notFound(what)
  return v
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: `No route for ${req.method} ${req.path}` } })
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'validation_error',
        message: 'Some fields are invalid',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    })
    return
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } })
    return
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'bad_json', message: 'Request body is not valid JSON' } })
    return
  }
  const msg = String(err?.message ?? '')
  if (msg.includes('UNIQUE constraint failed')) {
    res.status(409).json({ error: { code: 'conflict', message: 'That already exists' } })
    return
  }
  console.error(err)
  res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } })
}

/** Common zod pieces */
export const zId = z.string().min(1)
export const zDate = z.iso.date()
export const zDateTime = z.iso.datetime({ offset: true })
export const zMoney = z.number().int().nonnegative()
export const zEmail = z.email().transform((e) => e.toLowerCase().trim())
