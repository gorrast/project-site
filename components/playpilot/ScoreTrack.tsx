import { cn } from '@/lib/utils'

/** Marks for the two people, used wherever both appear: a filled dot and a ring that fits around it. */
export function PersonMark({ person, className }: { person: 'a' | 'b'; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block shrink-0 rounded-full',
        person === 'a' ? 'size-2 bg-accent' : 'size-3.5 border-2 border-ink bg-surface',
        className
      )}
    />
  )
}

const position = (score: number) => `${((score - 1) / 9) * 100}%`

/** Both scores on a 1–10 line. Decorative: always print the figures beside it. */
export function ScoreTrack({ a, b, className }: { a: number; b: number; className?: string }) {
  return (
    <div aria-hidden className={cn('px-[7px]', className)}>
      <div className="relative h-3.5">
        <div className="absolute inset-x-0 top-1/2 h-px bg-line-strong/50" />
        <div
          className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-ink-3"
          style={{ left: position(Math.min(a, b)), right: `calc(100% - ${position(Math.max(a, b))})` }}
        />
        <div className="absolute top-1/2 flex -translate-1/2" style={{ left: position(b) }}>
          <PersonMark person="b" />
        </div>
        <div className="absolute top-1/2 flex -translate-1/2" style={{ left: position(a) }}>
          <PersonMark person="a" />
        </div>
      </div>
    </div>
  )
}
