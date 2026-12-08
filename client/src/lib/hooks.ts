import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from './api'
import { useSession } from './session'

/**
 * GET a path and keep the result in state. Pass null to skip.
 * Paths starting with `~` are scoped to the current academy and refetch when it changes.
 */
export function useApi<T>(path: string | null) {
  const { current } = useSession()
  const tenant = current?.tenant.id
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(!!path)
  const seq = useRef(0)

  const load = useCallback(async () => {
    if (!path || (path.startsWith('~') && !tenant)) return
    const n = ++seq.current
    setLoading(true)
    try {
      const d = await api<T>(path)
      if (n === seq.current) {
        setData(d)
        setError(null)
      }
    } catch (e) {
      if (n === seq.current) setError(e instanceof ApiError ? e : new ApiError(0, 'network', 'Can’t reach the server'))
    } finally {
      if (n === seq.current) setLoading(false)
    }
  }, [path, tenant])

  useEffect(() => {
    void load()
  }, [load])

  return { data, error, loading, reload: load, setData }
}

/** Run a mutation with busy/error state. Returns the result, or undefined if it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const run = useCallback(async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true)
    setError(null)
    try {
      return await fn()
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'network', String((e as Error)?.message ?? e)))
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, run, setError }
}

/** Remember a choice (e.g. selected batch) across pages for this browser. */
export function useStored(key: string, initial: string | null = null) {
  const [v, setV] = useState<string | null>(() => {
    try {
      return localStorage.getItem(key) ?? initial
    } catch {
      return initial
    }
  })
  const set = useCallback(
    (x: string | null) => {
      setV(x)
      try {
        if (x === null) localStorage.removeItem(key)
        else localStorage.setItem(key, x)
      } catch {
        /* ignore */
      }
    },
    [key],
  )
  return [v, set] as const
}
