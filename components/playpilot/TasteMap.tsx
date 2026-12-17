'use client'

import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { inRegion, type Region, type SharedTitle } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { PersonMark } from './ScoreTrack'
import type { Person } from './types'

/** One square: the score on the horizontal axis and the one on the vertical axis. */
export type Cell = [number, number]

const SCORES = Array.from({ length: 10 }, (_, i) => i + 1)
// Nothing between 50% and 100%: no text colour is readable there in both themes.
const FILLS = [
  'bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface-2))] text-ink',
  'bg-[color-mix(in_srgb,var(--accent)_34%,var(--surface-2))] text-ink',
  'bg-[color-mix(in_srgb,var(--accent)_50%,var(--surface-2))] text-ink',
  'bg-accent text-accent-ink',
]
const ARROWS: Record<string, Cell> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
}

const clamp = (score: number) => Math.min(10, Math.max(1, score))
export const cellKey = (scores: number[]) => scores.map(Math.round).join('-')

interface TasteMapProps {
  people: [Person, Person]
  shared: SharedTitle[]
  region: Region
  cell: Cell | null
  onSelectCell: (cell: Cell | null) => void
}

/** Two people's shared titles on a grid of one's score against the other's. */
export default function TasteMap({ people: [across, up], shared, region, cell, onSelectCell }: TasteMapProps) {
  // One tab stop for the whole grid; arrow keys move it.
  const [focused, setFocused] = useState<Cell>([8, 8])
  const gridRef = useRef<HTMLDivElement>(null)

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const { scores } of shared) map.set(cellKey(scores), (map.get(cellKey(scores)) ?? 0) + 1)
    return map
  }, [shared])
  const largest = Math.max(1, ...counts.values())

  function handleKeyDown(event: KeyboardEvent) {
    const step = ARROWS[event.key]
    if (!step) return
    event.preventDefault()
    const next: Cell = [clamp(focused[0] + step[0]), clamp(focused[1] + step[1])]
    setFocused(next)
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-cell="${cellKey(next)}"]`)?.focus()
  }

  return (
    <div className="self-start rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <p className="mb-3 flex items-center gap-2 text-[13px] text-ink-2">
        <PersonMark person={up.index} />
        <span className="min-w-0 truncate">{up.name}&apos;s score, upwards</span>
      </p>
      <div
        ref={gridRef}
        role="group"
        aria-label={`Shared titles by score. Columns are ${across.name}'s score, rows are ${up.name}'s. Arrow keys move between squares.`}
        onKeyDown={handleKeyDown}
        className="grid grid-cols-[1.25rem_repeat(10,minmax(0,1fr))] gap-[3px] font-mono text-[11px] tabular-nums"
      >
        {[...SCORES].reverse().map(y => [
          <span key={`row-${y}`} aria-hidden className="self-center text-ink-3">{y}</span>,
          ...SCORES.map(x => {
            const here: Cell = [x, y]
            const count = counts.get(cellKey(here)) ?? 0
            const selected = cell !== null && cellKey(cell) === cellKey(here)
            const lit = cell ? selected : inRegion(here, region)
            const level = Math.min(3, Math.floor(Math.sqrt(count / largest) * 4))
            return (
              <button
                key={cellKey(here)}
                type="button"
                data-cell={cellKey(here)}
                tabIndex={cellKey(focused) === cellKey(here) ? 0 : -1}
                aria-disabled={count === 0}
                aria-pressed={selected}
                aria-label={`${across.name} ${x}, ${up.name} ${y}: ${count} titles`}
                onFocus={() => setFocused(here)}
                onClick={() => { if (count > 0) onSelectCell(selected ? null : here) }}
                className={cn(
                  'aspect-square rounded-[6px]',
                  count === 0
                    ? cn('cursor-default', lit && region !== 'all' && !cell ? 'bg-accent-soft' : 'bg-page')
                    : cn('cursor-pointer', lit ? FILLS[level] : 'bg-surface-2 text-ink-3'),
                  selected && 'outline-2 outline-offset-1 outline-ink'
                )}
              >
                {count > 0 && count}
              </button>
            )
          }),
        ])}
        <span aria-hidden />
        {SCORES.map(x => (
          <span key={x} aria-hidden className="pt-1 text-center text-ink-3">{x}</span>
        ))}
      </div>
      <p className="mt-2 flex items-center justify-end gap-2 text-[13px] text-ink-2">
        <PersonMark person={across.index} />
        <span className="min-w-0 truncate">{across.name}&apos;s score, to the right</span>
      </p>
    </div>
  )
}
