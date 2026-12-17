'use client'

import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Segmented } from '@/components/ui/segmented'
import { inRegion, sortForRegion, type Region, type SharedTitle } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { PersonMark, ScoreTrack } from './ScoreTrack'
import { titleMeta } from './titleMeta'

interface Cell {
  a: number
  b: number
}

const SCORES = Array.from({ length: 10 }, (_, i) => i + 1)
const REGIONS: { value: Region; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'liked', label: 'Both liked' },
  { value: 'disliked', label: 'Both disliked' },
  { value: 'disagree', label: 'Disagree' },
]
// Nothing between 50% and 100%: no text colour is readable there in both themes.
const FILLS = [
  'bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface-2))] text-ink',
  'bg-[color-mix(in_srgb,var(--accent)_34%,var(--surface-2))] text-ink',
  'bg-[color-mix(in_srgb,var(--accent)_50%,var(--surface-2))] text-ink',
  'bg-accent text-accent-ink',
]
const ARROWS: Record<string, Cell> = {
  ArrowLeft: { a: -1, b: 0 },
  ArrowRight: { a: 1, b: 0 },
  ArrowUp: { a: 0, b: 1 },
  ArrowDown: { a: 0, b: -1 },
}

const cellOf = (s: SharedTitle): Cell => ({ a: Math.round(s.a), b: Math.round(s.b) })
const keyOf = ({ a, b }: Cell) => `${a}-${b}`
const clamp = (score: number) => Math.min(10, Math.max(1, score))

/** Every shared title on a grid of one person's score against the other's. The grid filters the list. */
export default function TasteMap({ shared, nameA, nameB }: { shared: SharedTitle[]; nameA: string; nameB: string }) {
  const [region, setRegion] = useState<Region>('all')
  const [cell, setCell] = useState<Cell | null>(null)
  // One tab stop for the whole grid; arrow keys move it.
  const [focused, setFocused] = useState<Cell>({ a: 8, b: 8 })
  const gridRef = useRef<HTMLDivElement>(null)

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of shared) map.set(keyOf(cellOf(s)), (map.get(keyOf(cellOf(s))) ?? 0) + 1)
    return map
  }, [shared])
  const largest = Math.max(1, ...counts.values())

  const listed = useMemo(
    () => sortForRegion(shared.filter(s => (cell ? keyOf(cellOf(s)) === keyOf(cell) : inRegion(s, region))), region),
    [shared, region, cell]
  )

  function handleKeyDown(event: KeyboardEvent) {
    const step = ARROWS[event.key]
    if (!step) return
    event.preventDefault()
    const next = { a: clamp(focused.a + step.a), b: clamp(focused.b + step.b) }
    setFocused(next)
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-cell="${keyOf(next)}"]`)?.focus()
  }

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Titles to show"
        className="self-start"
        options={REGIONS.map(r => ({ ...r, label: `${r.label} · ${shared.filter(s => inRegion(s, r.value)).length}` }))}
        value={region}
        onChange={value => { setRegion(value); setCell(null) }}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <div className="self-start rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <p className="mb-3 flex items-center gap-2 text-[13px] text-ink-2">
            <PersonMark person="b" />
            <span className="min-w-0 truncate">{nameB}&apos;s score, upwards</span>
          </p>
          <div
            ref={gridRef}
            role="group"
            aria-label={`Shared titles by score. Columns are ${nameA}'s score, rows are ${nameB}'s. Arrow keys move between squares.`}
            onKeyDown={handleKeyDown}
            className="grid grid-cols-[1.25rem_repeat(10,minmax(0,1fr))] gap-[3px] font-mono text-[11px] tabular-nums"
          >
            {[...SCORES].reverse().map(b => [
              <span key={`row-${b}`} aria-hidden className="self-center text-ink-3">{b}</span>,
              ...SCORES.map(a => {
                const here = { a, b }
                const count = counts.get(keyOf(here)) ?? 0
                const selected = cell !== null && keyOf(cell) === keyOf(here)
                const lit = cell ? selected : inRegion(here, region)
                const level = Math.min(3, Math.floor(Math.sqrt(count / largest) * 4))
                return (
                  <button
                    key={keyOf(here)}
                    type="button"
                    data-cell={keyOf(here)}
                    tabIndex={keyOf(focused) === keyOf(here) ? 0 : -1}
                    aria-disabled={count === 0}
                    aria-pressed={selected}
                    aria-label={`${nameA} ${a}, ${nameB} ${b}: ${count} titles`}
                    onFocus={() => setFocused(here)}
                    onClick={() => { if (count > 0) setCell(selected ? null : here) }}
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
            {SCORES.map(a => (
              <span key={a} aria-hidden className="pt-1 text-center text-ink-3">{a}</span>
            ))}
          </div>
          <p className="mt-2 flex items-center justify-end gap-2 text-[13px] text-ink-2">
            <PersonMark person="a" />
            <span className="min-w-0 truncate">{nameA}&apos;s score, to the right</span>
          </p>
        </div>

        <div className="flex max-h-[540px] min-w-0 flex-col rounded-2xl border border-line bg-surface">
          <p aria-live="polite" className="border-b border-line px-4 py-3.5 text-sm text-ink-2 sm:px-5">
            <span className="font-mono font-medium text-ink tabular-nums">{listed.length}</span>{' '}
            {listed.length === 1 ? 'title' : 'titles'}
            {cell && `: ${nameA} gave ${cell.a}, ${nameB} gave ${cell.b}`}
          </p>
          {listed.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-ink-3">No shared titles here. Pick another group or square.</p>
          ) : (
            <ul tabIndex={0} aria-label="Titles" className="relative min-h-0 overflow-y-auto">
              {listed.map(({ title, a, b }) => (
                <li
                  key={title.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_140px_auto] sm:px-5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{title.title}</div>
                    <div className="truncate text-xs text-ink-3">{titleMeta(title)}</div>
                  </div>
                  <ScoreTrack a={a} b={b} className="order-last col-span-2 sm:order-none sm:col-span-1" />
                  <div className="flex gap-3 font-mono text-sm font-medium tabular-nums">
                    <span className="w-5 text-right text-accent-text"><span className="sr-only">{nameA} </span>{a}</span>
                    <span className="w-5 text-right"><span className="sr-only">{nameB} </span>{b}</span>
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
