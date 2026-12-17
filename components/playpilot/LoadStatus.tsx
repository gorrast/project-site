'use client'

import { useEffect, useState } from 'react'
import { Check, CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ResolveProfileRetryInfo } from '@/lib/playpilot/resolveProfile'
import type { PlayPilotRatingsResponse } from './types'

/** One requested username and how far its lookup has come. */
export type Lookup = { username: string } & (
  | { status: 'loading'; retry?: ResolveProfileRetryInfo }
  // `held` keeps a finished profile out of the results until the rest of its batch is in.
  | { status: 'done'; profile: PlayPilotRatingsResponse; held: boolean }
  | { status: 'failed'; error: string }
)

const BARS = [3, 5, 7, 10, 14, 20, 24, 21, 12, 6]

/** A small histogram that pulses from left to right. */
function PulsingBars() {
  return (
    <span aria-hidden className="flex h-6 items-end gap-[3px]">
      {BARS.map((height, i) => (
        <span
          key={i}
          className="w-1.5 rounded-t-[1px] bg-accent motion-safe:animate-pulse"
          style={{ height, animationDelay: `${i * 120}ms`, animationDuration: '1.4s' }}
        />
      ))}
    </span>
  )
}

/** Mount with a new key for each attempt. */
function RetryNote({ attempt, maxAttempts, waitMs }: ResolveProfileRetryInfo) {
  const [seconds, setSeconds] = useState(Math.round(waitMs / 1000))
  useEffect(() => {
    if (seconds <= 0) return
    const timer = setTimeout(() => setSeconds(s => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [seconds])
  return `Blocked on try ${attempt} of ${maxAttempts}. ${seconds > 0 ? `Trying again in ${seconds}s` : 'Trying again'}`
}

/** Everyone's progress while anything loads; afterwards only the lookups that failed. */
export default function LoadStatus({ lookups, onRetry }: { lookups: Lookup[]; onRetry: (username: string) => void }) {
  const loading = lookups.some(l => l.status === 'loading')
  const listed = loading ? lookups : lookups.filter(l => l.status === 'failed')

  return (
    <div aria-live="polite" className="max-w-[640px]">
      {listed.length > 0 && (
        <ul className="mt-3 rounded-2xl border border-line bg-surface px-4 sm:px-5">
          {listed.map(lookup => (
            <li key={lookup.username} className="flex min-h-14 items-center gap-4 border-t border-line py-2.5 first:border-t-0">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{lookup.username}</div>
                <div className="text-[13px] text-ink-3">
                  {lookup.status === 'loading' && (lookup.retry ? <RetryNote key={lookup.retry.attempt} {...lookup.retry} /> : 'Fetching ratings')}
                  {lookup.status === 'done' && `${lookup.profile.ratings.length} ratings`}
                  {lookup.status === 'failed' && <span className="text-neg">{lookup.error}.</span>}
                </div>
              </div>
              {lookup.status === 'loading' && <PulsingBars />}
              {lookup.status === 'done' && <Check className="size-4 text-pos" aria-hidden />}
              {lookup.status === 'failed' && (
                <>
                  <Button type="button" variant="secondary" size="sm" onClick={() => onRetry(lookup.username)}>
                    Try again
                  </Button>
                  <CircleAlert className="size-4 text-neg" aria-hidden />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
