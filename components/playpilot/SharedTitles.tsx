'use client'

import { useMemo, useState } from 'react'
import { Segmented } from '@/components/ui/segmented'
import { inRegion, sortForRegion, type Region, type GroupTitle } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { figureColor, PersonMark, ScoreCells, ScoreTrack } from './ScoreTrack'
import TasteMap, { cellKey, type Cell } from './TasteMap'
import { titleMeta } from './titleMeta'
import type { Person } from './types'

/** Titles `people` have in common, filtered by group. Two people also get the taste map. */
export default function SharedTitles({ people, shared }: { people: Person[]; shared: GroupTitle[] }) {
  const [region, setRegion] = useState<Region>(
    // Opens on the first group that has titles.
    () => (['liked', 'disagree', 'disliked'] as const).find(r => shared.some(s => inRegion(s.scores, r))) ?? 'liked'
  )
  const [cell, setCell] = useState<Cell | null>(null)

  const pair = people.length === 2
  const numbered = people[0].numbered
  const regions: { value: Region; label: string }[] = [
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
      <Segmented<Region | 'square'>
        label="Titles to show"
        className="self-start"
        options={regions.map(r => ({ ...r, label: `${r.label} · ${shared.filter(s => inRegion(s.scores, r.value)).length}` }))}
        // A picked square replaces the group, so no group is marked.
        value={cell ? 'square' : region}
        onChange={value => { if (value !== 'square') setRegion(value); setCell(null) }}
      />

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
          <div className="sticky top-0 z-40 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-3 sm:px-5">
            <p aria-live="polite" className="text-sm text-ink-2">
              <span className="font-mono font-medium text-ink tabular-nums">{listed.length}</span>{' '}
              {listed.length === 1 ? 'title' : 'titles'}
              {cell && `: ${people[0].name} gave ${cell[0]}, ${people[1].name} gave ${cell[1]}`}
            </p>
            <div aria-hidden className={cn('flex', numbered ? 'w-full gap-[3px] md:w-auto' : 'gap-3')}>
              {people.map(p => (
                <span
                  key={p.index}
                  title={p.name}
                  className={cn('flex h-[22px] items-center justify-center', numbered ? 'max-w-9 min-w-0 flex-1 md:w-9 md:flex-none' : 'w-5')}
                >
                  <PersonMark person={p} />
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
                    'grid items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0 sm:px-5',
                    numbered ? 'md:grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]',
                    !numbered && (pair ? 'sm:grid-cols-[minmax(0,1fr)_140px_auto]' : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,320px)_auto]')
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{title.title}</div>
                    <div className="truncate text-xs text-ink-3">{titleMeta(title)}</div>
                  </div>
                  {numbered ? <ScoreCells people={people} scores={scores} /> : (
                    <>
                      <ScoreTrack people={people} scores={scores} className="order-last col-span-2 sm:order-none sm:col-span-1" />
                      <div className="flex gap-3 font-mono text-sm font-medium tabular-nums">
                        {people.map((p, i) => (
                          <span key={p.index} className={cn('w-5 text-center', figureColor(p.index))}>
                            <span className="sr-only">{p.name} </span>{scores[i] ?? '–'}
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
