/** Tiny fetch wrapper for the CohortDesk API (proxied by Vite at /api). */

const TOKEN_KEY = 'cd_token'
const TENANT_KEY = 'cd_tenant'

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

export const store = {
  get token() {
    return read(TOKEN_KEY)
  },
  set token(v: string | null) {
    write(TOKEN_KEY, v)
  },
  get tenantId() {
    return read(TENANT_KEY)
  },
  set tenantId(v: string | null) {
    write(TENANT_KEY, v)
  },
}

export class ApiError extends Error {
  status: number
  code: string
  details?: Record<string, unknown> & { requiredPlan?: string; feature?: string; limit?: string }
  constructor(status: number, code: string, message: string, details?: ApiError['details']) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
  /** 402 — the academy needs a higher plan for this. */
  get needsUpgrade() {
    return this.status === 402
  }
}

/** `~/students` → `/api/tenants/<current>/students`; `/auth/me` → `/api/auth/me`. */
export function resolve(path: string) {
  if (path.startsWith('~')) {
    const t = store.tenantId
    if (!t) throw new ApiError(400, 'no_tenant', 'No academy selected')
    return `/api/tenants/${t}${path.slice(1)}`
  }
  return `/api${path}`
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = store.token
  const res = await fetch(resolve(path), {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  // 204 No Content → true, so callers can tell success from failure
  if (res.status === 204) return true as T
  const text = await res.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = text
  }
  if (!res.ok) {
    const e = (json as { error?: { code: string; message: string; details?: ApiError['details'] } })?.error
    if (res.status === 401 && token) window.dispatchEvent(new Event('cd:unauthorized'))
    if (res.status === 502 || res.status === 504 || (res.status === 500 && !e))
      throw new ApiError(res.status, 'server_down', 'Can’t reach the CohortDesk server. Is it running? (cd server && npm run dev)')
    throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? `Request failed (${res.status})`, e?.details)
  }
  return json as T
}

/** Download a file (e.g. CSV export) that needs the auth header. */
export async function download(path: string, filename: string) {
  const res = await fetch(resolve(path), { headers: { Authorization: `Bearer ${store.token}` } })
  if (!res.ok) {
    const j = await res.json().catch(() => null)
    throw new ApiError(res.status, j?.error?.code ?? 'error', j?.error?.message ?? 'Download failed', j?.error?.details)
  }
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  URL.revokeObjectURL(url)
}
