'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLoad } from '@/lib/tips/hooks'
import { fetchPicks } from '@/lib/tips/queries'
import type { Picks } from '@/lib/tips/types'

export type SaveState = 'idle' | 'saving' | 'error'

/** One player's picks. `change` shows the new picks at once and saves in the background, one request at
 *  a time so quick clicks reach the database in order. A failed save reloads what is really stored. */
export function usePicks(tournamentId: number, userId: string | null) {
  const stored = useLoad(userId && `${tournamentId}:${userId}`, () => fetchPicks(tournamentId, userId!))
  const [edited, setEdited] = useState<{ base: Picks; picks: Picks } | null>(null)
  const [state, setState] = useState<SaveState>('idle')
  const queue = useRef(Promise.resolve())
  const waiting = useRef(0)
  const anyFailed = useRef(false)

  // Local edits belong to the stored picks they were made on; a reload drops them.
  const picks = edited && edited.base === stored.data ? edited.picks : stored.data
  const { reload } = stored

  const change = useCallback(
    (next: (current: Picks) => Picks, save: () => Promise<void>) => {
      const base = stored.data
      if (!base) return
      setEdited(e => ({ base, picks: next(e && e.base === base ? e.picks : base) }))
      setState('saving')
      waiting.current++
      queue.current = queue.current.then(async () => {
        try {
          await save()
        } catch (error) {
          console.error(error)
          anyFailed.current = true
        }
        waiting.current--
        // Reload only when the queue is empty, or the fetch could miss a save that is still on its way.
        if (waiting.current > 0) return
        setState(anyFailed.current ? 'error' : 'idle')
        if (anyFailed.current) reload()
        anyFailed.current = false
      })
    },
    [stored.data, reload]
  )

  // Closing the tab mid-save would lose the pick.
  useEffect(() => {
    if (state !== 'saving') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [state])

  return { picks, failed: stored.failed, reload, change, state }
}
