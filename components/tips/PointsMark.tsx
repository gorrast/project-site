'use client'

import { useT } from '@/lib/tips/text'
import { cn } from '@/lib/utils'

/** Points for one pick. undefined = not decided yet, shown as – (DESIGN.md › Principles 3). */
export function PointsMark({ value }: { value: number | undefined }) {
  const { t, points } = useT()
  return (
    <span className={cn('inline-block min-w-12 text-right font-mono text-[13px] tabular-nums', value ? 'text-ink' : 'text-ink-3')}>
      {value === undefined ? '–' : <>{points(value)}<span className="text-[11px] text-ink-3"> {t('pointsSuffix')}</span></>}
    </span>
  )
}
