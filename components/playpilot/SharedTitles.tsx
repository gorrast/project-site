'use client'

import { useMemo, useState } from 'react'
import { Segmented } from '@/components/ui/segmented'
import { inRegion, sortForRegion, type Region, type SharedTitle } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { figureColor, PersonLegend, PersonMark, ScoreTrack } from './ScoreTrack'
import TasteMap, { cellKey, type Cell } from './TasteMap'
import { titleMeta } from './titleMeta'
import type { Person } from './types'

/** Titles everyone in `people` has rated, filtered by group. Two people also get the taste map. */
export default function SharedTitles({ people, shared }: { people: Person[]; shared: SharedTitle[] }) {
  const [region, setRegion] = useState<Region>('all')
  const [cell, setCell] = useState<Cell | null>(null)

  const pair = people.length === 2
  const regions: { value: Region; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'liked', label: pair ? 'Both liked' : 'Everyone liked' },
    { value: 'disliked', label: pair ? 'Both disliked' : 'Everyone disliked' },
    { value: 'disagree', label: 'Disagree' },
  ]

  const listed = useMemo(
    () => sortForRegion(shared.filter(({ scores }) => (cell ? cellKey(scores) === cellKey(cell) : inRegion(scores, region))), region),
    [shared, region, cell]
  )

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Titles to show"
        className="self-start"
        options={regions.map(r => ({ ...r, label: `${r.label} · ${shared.filter(s => inRegion(s.scores, r.value)).length}` }))}
        value={region}
        onChange={value => { setRegion(value); setCell(null) }}
      />

      {/* A pair's names are on the taste map's axes. */}
      {!pair && <PersonLegend people={people} />}

      <div className={cn('grid gap-4', pair && 'lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]')}>
        {pair && (
          <TasteMap people={[people[0], people[1]]} shared={shared} region={region} cell={cell} onSelectCell={setCell} />
        )}

        <div
          role="region"
          aria-label="Titles"
          tabIndex={0}
          className="relative max-h-[540px] min-w-0 overflow-y-auto rounded-2xl border border-line bg-surface"
        >
          {/* Inside the scroller so the marks stay above their columns. */}
          <div className="sticky top-0 z-40 flex items-center justify-between gap-4 border-b border-line bg-surface px-4 py-3 sm:px-5">
            <p aria-live="polite" className="text-sm text-ink-2">
              <span className="font-mono font-medium text-ink tabular-nums">{listed.length}</span>{' '}
              {listed.length === 1 ? 'title' : 'titles'}
              {cell && `: ${people[0].name} gave ${cell[0]}, ${people[1].name} gave ${cell[1]}`}
            </p>
            <div aria-hidden className="flex gap-3">
              {people.map(p => (
                <span key={p.index} title={p.name} className="flex h-[22px] w-5 items-center justify-center">
                  <PersonMark person={p.index} />
                </span>
              ))}
            </div>
          </div>
          {listed.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-ink-3">
              No shared titles here. Pick another group{pair && ' or square'}.
            </p>
          ) : (
            <ul>
              {listed.map(({ title, scores }) => (
                <li
                  key={title.id}
                  className={cn(
                    'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0 sm:px-5',
                    pair ? 'sm:grid-cols-[minmax(0,1fr)_140px_auto]' : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,320px)_auto]'
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{title.title}</div>
                    <div className="truncate text-xs text-ink-3">{titleMeta(title)}</div>
                  </div>
                  <ScoreTrack people={people} scores={scores} className="order-last col-span-2 sm:order-none sm:col-span-1" />
                  <div className="flex gap-3 font-mono text-sm font-medium tabular-nums">
                    {people.map((p, i) => (
                      <span key={p.index} className={cn('w-5 text-center', figureColor(p.index))}>
                        <span className="sr-only">{p.name} </span>{scores[i]}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
