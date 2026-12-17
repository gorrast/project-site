'use client'

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SectionHeading } from '@/components/SectionHeading'
import { genreScores, MIN_TITLES_PER_GENRE, NEUTRAL_SCORE, scoreRange } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { CELL_WIDTH, figureColor, MarkRow, PersonLegend, ScoreCells, ScoreTrack } from './ScoreTrack'
import type { Person } from './types'

/** Genres shown on a phone before asking for the rest. */
const PHONE_LIMIT = 8

/** How much each person likes each genre. Someone with too few ratings in a genre gets a dash and no mark. */
export default function GenreTaste({ people }: { people: Person[] }) {
  const genres = useMemo(() => genreScores(people.map(p => p.ratings)), [people])
  const [all, setAll] = useState(false)
  if (genres.length === 0) return null

  // One scale for every genre, so the rows can be compared.
  const [from, to] = scoreRange(genres.flatMap(g => g.tastes.flatMap(t => t?.score ?? [])))

  const numbered = people[0].numbered
  const wide = people.length > 3
  // The header and the rows share these, so the marks stay above their figures.
  const list = cn('grid gap-x-12 px-4 sm:px-6', !wide && 'lg:grid-cols-2')
  const row = cn(
    'grid grid-cols-1 items-center gap-x-2 gap-y-1 md:gap-x-4',
    numbered ? 'md:grid-cols-[minmax(0,1fr)_auto]'
      : cn(wide ? 'min-[360px]:grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]', wide ? 'md:grid-cols-[150px_minmax(0,1fr)_auto]' : 'md:grid-cols-[130px_minmax(0,1fr)_auto]')
  )
  // Phones get one shaded square per person, beside the genre name when they fit.
  const square = numbered ? CELL_WIDTH : wide ? 'w-7' : 'w-8'

  const header = (
    <>
      <span className={numbered ? 'max-md:hidden' : wide ? 'max-[359px]:hidden' : undefined} />
      {!numbered && (
        <span className="flex justify-between px-[11px] font-mono text-[11px] text-ink-3 tabular-nums max-md:hidden">
          <span className="w-0 text-center whitespace-nowrap"><span className="inline-block -translate-x-1/2">{from.toFixed(1)}</span></span>
          <span className="w-0 text-center whitespace-nowrap"><span className="inline-block -translate-x-1/2">{to.toFixed(1)}</span></span>
        </span>
      )}
      <MarkRow people={people} width={square} className={numbered ? undefined : 'md:hidden'} />
      {!numbered && <MarkRow people={people} width="w-9" className="gap-3 max-md:hidden" />}
    </>
  )

  return (
    <>
      <SectionHeading
        title="Taste by genre"
        info={
          <>
            <p>How much each person likes a genre, from their average and how many titles they&apos;ve rated in it. On larger screens that number is under the score.</p>
            <p>Few ratings keep the score near the neutral {NEUTRAL_SCORE}. With fewer than {MIN_TITLES_PER_GENRE} it&apos;s a dash.</p>
            <p>The genres where people differ most come first.{!numbered && ' On larger screens the line only covers the scores in use, shown at its ends, so differences look bigger than on a full 1–10 scale.'}</p>
          </>
        }
      >
        <PersonLegend people={people} />
      </SectionHeading>
      <div className="rounded-2xl border border-line bg-surface">
        {/* Sticks below the 64px site header. Screen readers get the name with each figure instead. */}
        <div aria-hidden className={cn(list, 'sticky top-16 z-20 rounded-t-2xl border-b border-line bg-surface')}>
          <div className={cn(row, 'py-1.5')}>{header}</div>
          {!wide && <div className={cn(row, 'py-1.5 max-lg:hidden')}>{header}</div>}
        </div>
        <ul className={cn(list, 'py-2')}>
          {genres.map(({ genre, tastes, counts }, i) => (
            <li key={genre} className={cn(row, 'py-1.5 md:py-2', !all && i >= PHONE_LIMIT && 'max-md:hidden')}>
              <div className="min-w-0 text-sm font-medium">{genre}</div>
              {numbered ? (
                <ScoreCells people={people} scores={tastes.map(t => t?.score ?? null)} notes={counts} digits={1} />
              ) : (
                <>
                  <div className="md:hidden"><ScoreCells people={people} scores={tastes.map(t => t?.score ?? null)} notes={counts} digits={1} width={square} /></div>
                  <ScoreTrack
                    people={people}
                    scores={tastes.map(t => t?.score ?? null)}
                    from={from}
                    to={to}
                    className="max-md:hidden"
                  />
                  <div className="flex gap-3 font-mono text-sm font-medium tabular-nums max-md:hidden">
                    {people.map((p, k) => {
                      const taste = tastes[k]
                      return (
                        <span
                          key={p.index}
                          title={`${p.name}: ${counts[k]} rated${taste ? `, average ${taste.average.toFixed(1)}` : ''}`}
                          className={cn('flex w-9 flex-col items-center leading-tight', taste ? figureColor(p.index) : 'text-ink-3')}
                        >
                          <span><span className="sr-only">{p.name} </span>{taste?.score.toFixed(1) ?? '–'}</span>
                          <span className="text-[11px] font-normal text-ink-3">{counts[k]}<span className="sr-only"> rated</span></span>
                        </span>
                      )
                    })}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
      {genres.length > PHONE_LIMIT && !all && (
        <Button variant="secondary" size="sm" className="mt-4 w-full md:hidden" onClick={() => setAll(true)}>
          Show all {genres.length} genres
        </Button>
      )}
    </>
  )
}
