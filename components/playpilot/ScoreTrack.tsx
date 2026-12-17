import { cn } from '@/lib/utils'

// Shapes that stay visible on top of each other, so equal scores still show everyone.
const MARKS = [
  'z-30 size-2 rounded-full bg-accent',
  'z-20 size-3.5 rounded-full border-2 border-ink bg-surface',
  'z-10 h-[22px] w-[3px] rounded-full bg-[var(--p7)]',
  'size-4 rotate-45 border-2 border-[var(--p2)]',
  'size-[22px] rounded-[3px] border-2 border-[var(--p9)]',
  'h-2 w-3 bg-[var(--p12)] [clip-path:polygon(0_0,100%_0,50%_100%)]',
]

/** A person's mark, used wherever several people appear. `person` is their place in the form. */
export function PersonMark({ person, className }: { person: number; className?: string }) {
  return <span aria-hidden className={cn('inline-block shrink-0', MARKS[person], className)} />
}

export function PersonLegend({ people }: { people: { index: number; name: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-ink-2">
      {people.map(p => (
        <span key={p.index} className="inline-flex items-center gap-2.5"><PersonMark person={p.index} />{p.name}</span>
      ))}
    </div>
  )
}

// The sixth mark is a pin that points at the line from above instead of sitting on it.
const PIN = 5

/** Figures in the first person's colour read as "yours"; the rest are told apart by column order. */
export const figureColor = (person: number) => (person === 0 ? 'text-accent-text' : 'text-ink')

const position = (score: number) => `${((score - 1) / 9) * 100}%`

/** Everyone's score on a 1–10 line; null leaves a person out. Decorative: always print the figures beside it. */
export function ScoreTrack({ people, scores, className }: { people: { index: number }[]; scores: (number | null)[]; className?: string }) {
  const known = scores.filter(score => score !== null)
  return (
    <div aria-hidden className={cn('px-[11px]', className)}>
      <div className={cn('relative isolate h-[22px]', people.some(p => p.index === PIN) && 'mt-2')}>
        <div className="absolute inset-x-0 top-1/2 h-px bg-line-strong/50" />
        <div
          className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-ink-3"
          style={{ left: position(Math.min(...known)), right: `calc(100% - ${position(Math.max(...known))})` }}
        />
        {people.map(({ index }, i) => {
          const score = scores[i]
          return score !== null && (
            <span key={index} className={cn('absolute', index === PIN ? '-top-1.5' : 'top-1/2')} style={{ left: position(score) }}>
              <PersonMark person={index} className="absolute -translate-1/2" />
            </span>
          )
        })}
      </div>
    </div>
  )
}
