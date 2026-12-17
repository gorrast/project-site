'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { SectionHeading } from '@/components/SectionHeading'
import { EXPECTED_SHARES, MIN_SHARED, ratingStyle } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { RatingLevel } from './RatingLevel'
import { PersonMark } from './ScoreTrack'
import type { Person } from './types'

const SCORES = Array.from({ length: 10 }, (_, i) => i + 1)
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-3 gap-y-2 md:grid-cols-[190px_minmax(0,1fr)_72px] md:gap-x-5'
const BARS = 'order-last col-span-2 grid grid-cols-10 gap-1 md:order-none md:col-span-1'

const percent = (share: number) => (share > 0 && share < 0.0005 ? '<0.1%' : `${(share * 100).toFixed(1)}%`)

/** One histogram per person on the same scale, against the expected spread. Highest average first. */
export default function RatingDistributions({ people, note, children }: { people: Person[]; note?: string; children?: ReactNode }) {
  // Hovering or picking a score compares it across everyone.
  const [hovered, setHovered] = useState<number | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const shown = hovered ?? picked

  const rows = useMemo(
    () =>
      people
        .map(person => {
          const { counts, average, style } = ratingStyle(person.ratings)
          const total = person.ratings.length
          return { person, total, counts, average, style, shares: counts.map(c => (total > 0 ? c / total : 0)) }
        })
        .sort((x, y) => (y.average ?? 0) - (x.average ?? 0)),
    [people]
  )
  // Shares, not counts, on one scale: someone with few ratings is as easy to read as someone with thousands.
  const tallest = Math.max(...EXPECTED_SHARES, ...rows.flatMap(r => r.shares))
  const height = (share: number) => `calc(var(--bar) * ${share / tallest})`

  return (
    <>
      <SectionHeading
        title="Rating distribution"
        caption={note}
        info={
          <>
            <p>The bars show the share of each person&apos;s ratings at every score, highest average first.</p>
            <p>The lines show what&apos;s usual: the average of 387 randomly picked PlayPilot users with at least 50 ratings. Their average score is 7.4.</p>
            <p>The five steps from very harsh to very generous compare someone&apos;s average with those users. Half of them are normal, and the outer steps are a tenth each. Films and TV count together there, and TV tends to get slightly higher scores.</p>
          </>
        }
      >
        {children}
      </SectionHeading>
      <div className="rounded-2xl border border-line bg-surface px-4 pt-3 pb-4 [--bar:60px] sm:px-6 md:[--bar:96px]" onMouseLeave={() => setHovered(null)}>
        <div className={cn(ROW, 'py-2 font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase')}>
          <span>Person</span>
          <span className="hidden items-center gap-2 md:flex">
            Share of ratings
            <span aria-hidden className="ml-3 h-0.5 w-5 bg-ink" />
            Usual
          </span>
          <span className="w-[72px] text-right">Average</span>
        </div>
        <ul>
          {rows.map(({ person, total, counts, average, style, shares }) => (
            <li key={person.index} className={cn(ROW, 'border-t border-line py-3')}>
              <div className="min-w-0 self-center">
                <div className="flex items-center gap-2.5 text-sm font-medium">
                  <span className="flex w-[22px] shrink-0 justify-center"><PersonMark person={person} /></span>
                  <span className="truncate" title={person.name}>{person.name}</span>
                </div>
                <div className="pl-8 text-xs text-ink-3">{total} {total === 1 ? 'rating' : 'ratings'}</div>
                <div className="pl-8 text-xs text-ink-2">
                  {style ? <RatingLevel level={style.level} /> : `Too few to judge (under ${MIN_SHARED})`}
                </div>
                {style?.range && <div className="pl-8 text-xs text-ink-3">{style.range}</div>}
              </div>
              <div
                role="img"
                aria-label={SCORES.map(s => `${s}: ${counts[s - 1]} ratings, ${percent(shares[s - 1])}`).join('; ')}
                className={BARS}
              >
                {SCORES.map((score, i) => (
                  <div
                    key={score}
                    onMouseEnter={() => setHovered(score)}
                    onClick={() => setPicked(p => (p === score ? null : score))}
                    className="flex cursor-pointer flex-col justify-end"
                  >
                    <div
                      className={cn('flex flex-col items-center pb-1 whitespace-nowrap font-mono text-[11px] leading-tight tabular-nums', shown !== score && 'invisible')}
                      // Keeps the figures clear of the expected line when the bar is shorter than it.
                      style={{ marginBottom: height(Math.max(0, EXPECTED_SHARES[i] - shares[i])) }}
                    >
                      <div className="font-medium text-ink">{counts[i]}</div>
                      <div className="text-ink-3">{percent(shares[i])}</div>
                    </div>
                    <div className="relative" style={{ height: shares[i] > 0 ? `max(2px, ${height(shares[i])})` : 0 }}>
                      <div className={cn('size-full rounded-t-[2px] bg-accent', shown !== null && shown !== score && 'opacity-35')} />
                      <div className="absolute inset-x-0 h-0.5 bg-ink" style={{ bottom: height(EXPECTED_SHARES[i]) }} />
                    </div>
                    <div className="h-px shrink-0 bg-line-strong/50" />
                  </div>
                ))}
              </div>
              <span className="w-[72px] self-center text-right font-mono text-xl font-medium tabular-nums">{average?.toFixed(1) ?? '–'}</span>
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
        <p aria-live="polite" className="mt-2 text-center text-xs text-ink-3">
          {shown === null
            ? 'Pick a score to see the figures.'
            : `Usual: ${percent(EXPECTED_SHARES[shown - 1])} of ratings at ${shown}.`}
        </p>
      </div>
    </>
  )
}
