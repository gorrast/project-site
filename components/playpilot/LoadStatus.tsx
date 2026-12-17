'use client'

import { useEffect, useState } from 'react'
import { Check, CircleAlert } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { calmTransition } from '@/components/ui/Motion'
import { ratingStyle } from '@/lib/playpilot/compare'
import type { ResolveProfileRetryInfo } from '@/lib/playpilot/resolveProfile'
import { cn } from '@/lib/utils'
import type { PlayPilotRating, PlayPilotRatingsResponse } from './types'

/** One requested username and how far its lookup has come. */
export type Lookup = { username: string } & (
  | { status: 'loading'; queued?: boolean; retry?: ResolveProfileRetryInfo }
  // `held` keeps a finished profile out of the results until the rest of its batch is in.
  | { status: 'done'; profile: PlayPilotRatingsResponse; held: boolean }
  | { status: 'failed'; error: string }
)

const PLACEHOLDER = [3, 5, 7, 10, 14, 20, 24, 21, 12, 6]
const HEIGHT = 24

function barHeights(ratings: PlayPilotRating[]) {
  const { counts } = ratingStyle(ratings)
  const tallest = Math.max(1, ...counts)
  return counts.map(count => Math.max(1, (count / tallest) * HEIGHT))
}

/** A small histogram that pulses while loading, then settles into the person's own ratings. */
function Bars({ ratings }: { ratings: PlayPilotRating[] | null }) {
  const heights = ratings ? barHeights(ratings) : PLACEHOLDER
  return (
    <span aria-hidden className="flex h-6 shrink-0 items-end gap-[3px]">
      {heights.map((height, i) => (
        <span
          key={i}
          className={cn(
            'w-1.5 rounded-t-[1px] bg-accent transition-[height] duration-500 ease-(--ease-calm) motion-reduce:transition-none',
            !ratings && 'motion-safe:animate-pulse'
          )}
          style={{ height, animationDelay: `${i * 120}ms`, animationDuration: '1.4s' }}
        />
      ))}
    </span>
  )
}

/** Drawn over the finished rows once every lookup has succeeded, after their bars have settled. */
function AllDone({ small }: { small: boolean }) {
  const reduced = useReducedMotion()
  const step = (delay: number, duration: number) => (reduced ? { duration: 0 } : { delay, duration, ease: calmTransition.ease })
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <motion.svg
        viewBox="0 0 48 48"
        className={small ? 'size-11' : 'size-24'}
        fill="none"
        aria-hidden
        initial={reduced ? false : { scale: 0.6, opacity: 0 }}
        animate={{ scale: [null, 1.08, 1], opacity: 1 }}
        transition={step(0.45, 0.5)}
      >
        <circle cx="24" cy="24" r="22" className="fill-accent" />
        <motion.path
          d="M14.5 24.5 21.5 31.5 34 18"
          className="stroke-accent-ink"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduced ? false : { pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={step(0.7, 0.4)}
        />
      </motion.svg>
    </div>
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

/** Everyone's progress while `busy`; afterwards only the lookups that failed. */
export default function LoadStatus({ lookups, busy, onRetry }: { lookups: Lookup[]; busy: boolean; onRetry: (username: string) => void }) {
  const listed = busy ? lookups : lookups.filter(l => l.status === 'failed')
  const allDone = busy && lookups.every(l => l.status === 'done')
  const transition = { ...calmTransition, duration: useReducedMotion() ? 0 : 0.5 }
  const closed = { height: 0, opacity: 0 }
  const open = { height: 'auto', opacity: 1 }

  return (
    <div aria-live="polite">
      <AnimatePresence initial={false}>
        {listed.length > 0 && (
          <motion.div key="card" initial={closed} animate={open} exit={closed} transition={transition} className="overflow-hidden">
            <div className={cn('relative mt-3 rounded-2xl border border-line bg-surface', lookups.length <= 3 && 'max-w-[640px]')}>
              <ul className={cn('grid gap-x-10 px-4 transition-opacity delay-300 duration-300 sm:px-5', lookups.length > 3 && 'lg:grid-cols-2', allDone && 'opacity-15')}>
                <AnimatePresence initial={false}>
                  {listed.map(lookup => (
                    <motion.li key={lookup.username} exit={closed} transition={transition} className="overflow-hidden">
                      <div className="flex min-h-14 items-center gap-4 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{lookup.username}</div>
                          <div className="text-[13px] text-ink-3">
                            {lookup.status === 'loading' && (
                              lookup.retry ? <RetryNote key={lookup.retry.attempt} {...lookup.retry} /> : lookup.queued ? 'Waiting' : 'Fetching ratings'
                            )}
                            {lookup.status === 'done' && `${lookup.profile.ratings.length} ratings`}
                            {lookup.status === 'failed' && <span className="text-neg">{lookup.error}.</span>}
                          </div>
                        </div>
                        {lookup.status === 'failed' ? (
                          <>
                            <Button type="button" variant="secondary" size="sm" onClick={() => onRetry(lookup.username)}>
                              Try again
                            </Button>
                            <CircleAlert className="size-4 shrink-0 text-neg" aria-hidden />
                          </>
                        ) : (
                          <>
                            <Bars ratings={lookup.status === 'done' ? lookup.profile.ratings : null} />
                            <Check className={cn('size-4 shrink-0 text-pos transition-opacity duration-300', lookup.status !== 'done' && 'opacity-0')} aria-hidden />
                          </>
                        )}
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              {allDone && <AllDone small={lookups.length === 1} />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
