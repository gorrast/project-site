import { cn } from '@/lib/utils'
import type { Person } from './types'

// Shapes that stay visible on top of each other, so equal scores still show everyone.
const MARKS = [
  'z-30 size-2 rounded-full bg-accent',
  'z-20 size-3.5 rounded-full border-2 border-ink bg-surface',
  'z-10 h-[22px] w-[3px] rounded-full bg-[var(--p7)]',
  'size-4 rotate-45 border-2 border-[var(--p2)]',
  'size-[22px] rounded-[3px] border-2 border-[var(--p9)]',
  'h-2 w-3 bg-[var(--p12)] [clip-path:polygon(0_0,100%_0,50%_100%)]',
]

export const MARK_COUNT = MARKS.length

/** Steps of the project colour. Nothing between 50% and 100%: no text colour is readable there in both themes. */
export const HEAT = [
  'bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface-2))] text-ink',
  'bg-[color-mix(in_srgb,var(--accent)_34%,var(--surface-2))] text-ink',
  'bg-[color-mix(in_srgb,var(--accent)_50%,var(--surface-2))] text-ink',
  'bg-accent text-accent-ink',
]

type Marked = Pick<Person, 'index' | 'numbered'>

/** A person's mark, used wherever several people appear. */
export function PersonMark({ person, className }: { person: Marked; className?: string }) {
  if (person.numbered) {
    return (
      <span aria-hidden className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-3 font-mono text-[11px] font-medium text-ink', className)}>
        {person.index + 1}
      </span>
    )
  }
  return <span aria-hidden className={cn('inline-block shrink-0', MARKS[person.index], className)} />
}

export function PersonLegend({ people }: { people: Person[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-ink-2">
      {people.map(p => (
        <span key={p.index} className="inline-flex items-center gap-2.5"><PersonMark person={p} />{p.name}</span>
      ))}
    </div>
  )
}

// The sixth mark is a pin that points at the line from above instead of sitting on it.
const PIN = 5

/** Figures in the first person's colour read as "yours"; the rest are told apart by column order. */
export const figureColor = (person: number) => (person === 0 ? 'text-accent-text' : 'text-ink')

/** Everyone's score on a line from `from` to `to`; null leaves a person out. Decorative: always print the figures beside it. */
export function ScoreTrack({ people, scores, from = 1, to = 10, className }: {
  people: Marked[]
  scores: (number | null)[]
  from?: number
  to?: number
  className?: string
}) {
  const position = (score: number) => `${((score - from) / (to - from)) * 100}%`
  const known = scores.filter(score => score !== null)
  return (
    <div aria-hidden className={cn('px-[11px]', className)}>
      <div className={cn('relative isolate h-[22px]', people.some(p => p.index === PIN) && 'mt-2')}>
        <div className="absolute inset-x-0 top-1/2 h-px bg-line-strong/50" />
        <div
          className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-ink-3"
          style={{ left: position(Math.min(...known)), right: `calc(100% - ${position(Math.max(...known))})` }}
        />
        {people.map((person, i) => {
          const { index } = person
          const score = scores[i]
          return score !== null && (
            <span key={index} className={cn('absolute', index === PIN ? '-top-1.5' : 'top-1/2')} style={{ left: position(score) }}>
              <PersonMark person={person} className="absolute -translate-1/2" />
            </span>
          )
        })}
      </div>
    </div>
  )
}

const heatStep = (score: number) => (score < 5 ? -1 : score < 6.5 ? 0 : score < 7.5 ? 1 : score < 8.5 ? 2 : 3)

/** Width of one person's column, shared by the figures and the marks above them. */
export const CELL_WIDTH = 'max-w-9 min-w-0 flex-1 md:w-9 md:flex-none'

/** Everyone's mark, above columns of the same width and gap. */
export function MarkRow({ people, width = CELL_WIDTH, className }: { people: Person[]; width?: string; className?: string }) {
  return (
    <div aria-hidden className={cn('flex gap-[3px]', className)}>
      {people.map(p => (
        <span key={p.index} title={p.name} className={cn('flex h-[22px] items-center justify-center', width)}>
          <PersonMark person={p} />
        </span>
      ))}
    </div>
  )
}

/** One shaded square per person, for more people than a track can show. `notes` go under the scores. */
export function ScoreCells({ people, scores, notes, digits = 0, width = CELL_WIDTH }: {
  people: Person[]
  scores: (number | null)[]
  notes?: number[]
  digits?: number
  width?: string
}) {
  return (
    <div className="flex gap-[3px] font-mono text-sm font-medium tabular-nums max-[359px]:text-xs">
      {people.map((p, i) => {
        const score = scores[i]
        return (
          <div
            key={p.index}
            title={p.name}
            className={cn(
              'flex flex-col items-center justify-center rounded-[6px] py-1 leading-tight',
              width,
              score === null ? 'text-ink-3' : (HEAT[heatStep(score)] ?? 'bg-surface-2 text-ink')
            )}
          >
            <span><span className="sr-only">{p.name} </span>{score?.toFixed(digits) ?? '–'}</span>
            {notes && <span className="text-[10px] font-normal max-md:sr-only">{notes[i]}<span className="sr-only"> rated</span></span>}
          </div>
        )
      })}
    </div>
  )
}
