'use client'

import { useMemo } from 'react'
import { SectionHeading } from '@/components/SectionHeading'
import { genreScores, MIN_TITLES_PER_GENRE, NEUTRAL_SCORE } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { CELL_WIDTH, figureColor, PersonLegend, PersonMark, ScoreCells, ScoreTrack } from './ScoreTrack'
import type { Person } from './types'

/** How much each person likes each genre. Someone with too few ratings in a genre gets a dash and no mark. */
export default function GenreTaste({ people }: { people: Person[] }) {
  const genres = useMemo(() => genreScores(people.map(p => p.ratings)), [people])
  if (genres.length === 0) return null

  const numbered = people[0].numbered
  const wide = people.length > 3
  // The header and the rows share these, so the marks stay above their figures.
  const list = cn('grid gap-x-12 px-4 sm:px-6', !wide && 'lg:grid-cols-2')
  const row = cn(
    'grid items-center gap-x-4 gap-y-1',
    numbered ? 'md:grid-cols-[minmax(0,1fr)_auto]'
      : wide ? 'md:grid-cols-[150px_minmax(0,1fr)_auto]'
        : 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[130px_minmax(0,1fr)_auto]'
  )
  // Beside the genre name the columns can't flex: they'd shrink to their content, which differs per row.
  const figure = wide ? CELL_WIDTH : 'w-9'
  const figures = cn('flex', numbered ? 'gap-[3px]' : 'gap-3')

  const header = (
    <>
      <span className={cn('hidden', wide ? 'md:block' : 'block')} />
      {!numbered && <span className={cn('hidden', wide ? 'md:block' : 'sm:block')} />}
      <div className={figures}>
        {people.map(p => (
          <span key={p.index} title={p.name} className={cn('flex h-[22px] items-center justify-center', figure)}>
            <PersonMark person={p} />
          </span>
        ))}
      </div>
    </>
  )

  return (
    <>
      <SectionHeading
        title="Taste by genre"
        caption={`How much each person likes a genre, from their average and how many titles they've rated in it (the small figure). Few ratings keep it near the neutral ${NEUTRAL_SCORE}; fewer than ${MIN_TITLES_PER_GENRE} shows a dash. Widest gap first.`}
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
          {genres.map(({ genre, tastes, counts }) => (
            <li key={genre} className={cn(row, 'py-2')}>
              <div className="min-w-0 text-sm font-medium">{genre}</div>
              {numbered ? (
                <ScoreCells people={people} scores={tastes.map(t => t?.score ?? null)} notes={counts} digits={1} />
              ) : (
                <>
                  <ScoreTrack
                    people={people}
                    scores={tastes.map(t => t?.score ?? null)}
                    className={wide ? 'order-last md:order-none' : 'order-last col-span-2 sm:order-none sm:col-span-1'}
                  />
                  <div className={cn(figures, 'font-mono text-sm font-medium tabular-nums')}>
                    {people.map((p, i) => {
                      const taste = tastes[i]
                      return (
                        <span
                          key={p.index}
                          title={`${p.name}: ${counts[i]} rated${taste ? `, average ${taste.average.toFixed(1)}` : ''}`}
                          className={cn('flex flex-col items-center leading-tight', figure, taste ? figureColor(p.index) : 'text-ink-3')}
                        >
                          <span><span className="sr-only">{p.name} </span>{taste?.score.toFixed(1) ?? '–'}</span>
                          <span className="text-[11px] font-normal text-ink-3">{counts[i]}<span className="sr-only"> rated</span></span>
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
    </>
  )
}
