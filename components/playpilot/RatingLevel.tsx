import { RATING_LEVELS } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'

/** Where someone sits from harsh to generous: five steps with theirs filled, and the word for it. */
export function RatingLevel({ level }: { level: number }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-ink-2">
      <span aria-hidden className="inline-flex gap-[3px]">
        {RATING_LEVELS.map((name, i) => (
          <span key={name} className={cn('h-1.5 w-3 rounded-full', i === level ? 'bg-accent' : 'bg-surface-3')} />
        ))}
      </span>
      {RATING_LEVELS[level]}
    </span>
  )
}
