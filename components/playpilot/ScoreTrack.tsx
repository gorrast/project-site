import { cn } from '@/lib/utils'

// Four shapes that stay visible on top of each other, so equal scores still show everyone.
const MARKS = [
  'z-30 size-2 rounded-full bg-accent',
  'z-20 size-3.5 rounded-full border-2 border-ink bg-surface',
  'z-10 h-[22px] w-[3px] rounded-full bg-[var(--p7)]',
  'size-4 rotate-45 border-2 border-[var(--p2)]',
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

/** Figures in the first person's colour read as "yours"; the rest are told apart by column order. */
export const figureColor = (person: number) => (person === 0 ? 'text-accent-text' : 'text-ink')

const position = (score: number) => `${((score - 1) / 9) * 100}%`

/** Everyone's score on a 1–10 line. Decorative: always print the figures beside it. */
export function ScoreTrack({ people, scores, className }: { people: { index: number }[]; scores: number[]; className?: string }) {
  return (
    <div aria-hidden className={cn('px-[11px]', className)}>
      <div className="relative isolate h-[22px]">
        <div className="absolute inset-x-0 top-1/2 h-px bg-line-strong/50" />
        <div
          className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-ink-3"
          style={{ left: position(Math.min(...scores)), right: `calc(100% - ${position(Math.max(...scores))})` }}
        />
        {people.map(({ index }, i) => (
          <span key={index} className="absolute top-1/2" style={{ left: position(scores[i]) }}>
            <PersonMark person={index} className="absolute -translate-1/2" />
          </span>
        ))}
      </div>
    </div>
  )
}
