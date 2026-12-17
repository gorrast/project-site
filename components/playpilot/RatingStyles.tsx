'use client'

import { useMemo, useState } from 'react'
import { SectionHeading } from '@/components/SectionHeading'
import { MIN_SHARED, ratingStyles } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { PersonMark } from './ScoreTrack'
import type { Person } from './types'

const SCORES = Array.from({ length: 10 }, (_, i) => i + 1)
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-x-3 gap-y-2 md:gap-x-5 md:grid-cols-[170px_minmax(0,1fr)_72px_88px]'
const BARS = 'order-last col-span-3 grid grid-cols-10 gap-1 md:order-none md:col-span-1'

const percent = (share: number) => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`)

function liftText(lift: number | null) {
  if (lift === null) return '–'
  const rounded = Math.abs(lift).toFixed(1)
  return rounded === '0.0' ? '0.0' : `${lift > 0 ? '+' : '−'}${rounded}`
}

/** One histogram per person on the same scale, highest average first. */
export default function RatingStyles({ people }: { people: Person[] }) {
  // Hovering or picking a score compares it across everyone.
  const [hovered, setHovered] = useState<number | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const shown = hovered ?? picked

  const rows = useMemo(() => {
    const styles = ratingStyles(people.map(p => p.ratings))
    return people
      .map((person, i) => ({ person, ...styles[i] }))
      .sort((x, y) => (y.average ?? 0) - (x.average ?? 0))
  }, [people])
  // Shares, not counts, on one scale: someone with few ratings is as easy to read as someone with thousands.
  const tallest = Math.max(0.01, ...rows.flatMap(r => r.shares))

  return (
    <>
      <SectionHeading
        title="Who rates kindest"
        caption="How each person spreads their scores, highest average first. Against others compares the same titles only, so it isn't affected by who picks better films."
      />
      <div className="rounded-2xl border border-line bg-surface px-4 pt-3 pb-4 sm:px-6" onMouseLeave={() => setHovered(null)}>
        <div className={cn(ROW, 'py-2 font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase')}>
          <span>Person</span>
          <span aria-hidden className="hidden md:block">Share of ratings</span>
          <span className="w-[60px] md:w-[72px] text-right">Average</span>
          <span className="w-[60px] md:w-[88px] text-right">Against others</span>
        </div>
        <ul>
          {rows.map(({ person, count, average, shares, lift }) => (
            <li key={person.index} className={cn(ROW, 'border-t border-line py-3')}>
              <div className="min-w-0 self-center">
                <div className="flex items-center gap-2.5 text-sm font-medium">
                  <span className="flex w-[22px] shrink-0 justify-center"><PersonMark person={person.index} /></span>
                  <span className="truncate" title={person.name}>{person.name}</span>
                </div>
                <div className="pl-8 text-xs text-ink-3">{count} ratings</div>
              </div>
              <div
                role="img"
                aria-label={SCORES.map(s => `${s}: ${percent(shares[s - 1])}`).join(', ')}
                className={BARS}
              >
                {SCORES.map(score => (
                  <div
                    key={score}
                    onMouseEnter={() => setHovered(score)}
                    onClick={() => setPicked(p => (p === score ? null : score))}
                    className="flex h-[76px] cursor-pointer flex-col justify-end"
                  >
                    <span className={cn('pb-1 text-center font-mono text-[11px] text-ink tabular-nums', shown !== score && 'invisible')}>
                      {percent(shares[score - 1])}
                    </span>
                    <div
                      className={cn('rounded-t-[2px] bg-accent', shown !== null && shown !== score && 'opacity-35')}
                      // 20px is left for the figure above the bar.
                      style={{ height: `${(shares[score - 1] / tallest) * 56}px`, minHeight: shares[score - 1] > 0 ? 2 : 0 }}
                    />
                    <div className="h-px shrink-0 bg-line-strong/50" />
                  </div>
                ))}
              </div>
              <span className="w-[60px] md:w-[72px] self-center text-right font-mono text-xl font-medium tabular-nums">{average?.toFixed(1) ?? '–'}</span>
              <span
                className="w-[60px] md:w-[88px] self-center text-right font-mono text-sm text-ink-2 tabular-nums"
                title={lift === null ? `Fewer than ${MIN_SHARED} titles in common with the others` : undefined}
              >
                {liftText(lift)}
              </span>
            </li>
          ))}
        </ul>
        <div className={ROW}>
          <span className="hidden md:block" />
          <div className={BARS} role="group" aria-label="Score to compare">
            {SCORES.map(score => (
              <button
                key={score}
                type="button"
                aria-pressed={picked === score}
                onMouseEnter={() => setHovered(score)}
                onClick={() => setPicked(p => (p === score ? null : score))}
                className={cn('h-7 cursor-pointer rounded-[6px] font-mono text-[11px] tabular-nums', shown === score ? 'bg-accent-soft text-ink' : 'text-ink-3')}
              >
                {score}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-center text-xs text-ink-3">Pick a score to see how often each person gives it.</p>
      </div>
    </>
  )
}
