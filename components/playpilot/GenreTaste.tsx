'use client'

import { useMemo } from 'react'
import { SectionHeading } from '@/components/SectionHeading'
import { genreScores, MIN_TITLES_PER_GENRE, NEUTRAL_SCORE } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { figureColor, PersonLegend, ScoreCells, ScoreTrack } from './ScoreTrack'
import type { Person } from './types'

/** How much each person likes each genre. Someone with too few ratings in a genre gets a dash and no mark. */
export default function GenreTaste({ people }: { people: Person[] }) {
  const genres = useMemo(() => genreScores(people.map(p => p.ratings)), [people])
  if (genres.length === 0) return null

  const wide = people.length > 3
  const numbered = people[0].numbered
  return (
    <>
      <SectionHeading
        title="Taste by genre"
        caption={`How much each person likes a genre, from their average and how many titles they've rated in it (the small figure). Few ratings keep it near the neutral ${NEUTRAL_SCORE}; fewer than ${MIN_TITLES_PER_GENRE} shows a dash. Widest gap first.`}
      >
        <PersonLegend people={people} />
      </SectionHeading>
      <ul className={cn('grid gap-x-12 rounded-2xl border border-line bg-surface px-4 py-2 sm:px-6', !wide && 'lg:grid-cols-2')}>
        {genres.map(({ genre, tastes, counts }) => (
          <li
            key={genre}
            className={cn(
              'grid items-center gap-x-4 gap-y-1 py-2',
              numbered ? 'md:grid-cols-[minmax(0,1fr)_auto]' : wide ? 'md:grid-cols-[150px_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[130px_minmax(0,1fr)_auto]'
            )}
          >
            <div className="min-w-0 text-sm font-medium">{genre}</div>
            {numbered ? <ScoreCells people={people} scores={tastes.map(t => t?.score ?? null)} notes={counts} digits={1} /> : (
              <>
                <ScoreTrack
                  people={people}
                  scores={tastes.map(t => t?.score ?? null)}
                  className={wide ? 'order-last md:order-none' : 'order-last col-span-2 sm:order-none sm:col-span-1'}
                />
                <div className="flex gap-3 font-mono text-sm font-medium tabular-nums">
                  {people.map((p, i) => {
                    const taste = tastes[i]
                    return (
                      <span
                        key={p.index}
                        title={`${p.name}: ${counts[i]} rated${taste ? `, average ${taste.average.toFixed(1)}` : ''}`}
                        className={cn('flex w-9 flex-col items-end leading-tight', taste ? figureColor(p.index) : 'text-ink-3')}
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
    </>
  )
}
