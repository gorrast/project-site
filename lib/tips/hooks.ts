'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'

/** undefined while the session is being read. */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null>()
  useEffect(() => {
    const { data } = createSupabaseBrowserClient().auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])
  return session
}

interface LoadState<T> {
  key: string
  data?: T
  error?: unknown
}

/** Loads once per `key` (null = not yet). Keeps showing the old data while `reload()` runs. */
export function useLoad<T>(key: string | null, load: () => Promise<T>) {
  const [state, setState] = useState<LoadState<T>>()
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion(v => v + 1), [])

  useEffect(() => {
    if (key === null) return
    let current = true
    load().then(
      data => current && setState({ key, data }),
      error => {
        console.error(error)
        if (current) setState({ key, error })
      }
    )
    return () => {
      current = false
    }
    // `load` is a new function on every render; `key` says when its result would differ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version])

  const fresh = state?.key === key ? state : undefined
  return { data: fresh?.data, failed: fresh?.error !== undefined, reload }
}

/** Flips to true at `iso` without a reload. The database enforces the deadline; this is only for the UI. */
export function usePassed(iso: string | undefined): boolean {
  const [now, setNow] = useState(() => Date.now())
  const at = iso ? new Date(iso).getTime() : Infinity
  useEffect(() => {
    const wait = at - Date.now()
    if (wait <= 0 || !isFinite(wait)) return
    // setTimeout overflows above 2^31 ms (24 days), so long waits are taken in steps.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(wait + 50, 2 ** 31 - 1))
    return () => clearTimeout(timer)
  }, [at, now])
  return now >= at
}
