'use client'

import React from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Flame, ThumbsDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PlayerSeasonStats } from './types'

/** A streak needs more than four results in a row before it is shown. */
export const STREAK_MIN = 4

export function RankChange({ change }: { change: PlayerSeasonStats['rankChange'] }) {
  if (change === null) return null
  if (change === 0) {
    return (
      <span title="Same place as last week" className="font-mono text-[10px] text-ink-3">
        –
      </span>
    )
  }
  const up = change > 0
  return (
    <span
      title={`${up ? 'Up' : 'Down'} ${Math.abs(change)} since last week`}
      className={cn('inline-flex items-center font-mono text-[10px] tabular-nums', up ? 'text-pos' : 'text-neg')}
    >
      <span aria-hidden>{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? 'up' : 'down'}</span>
      {Math.abs(change)}
    </span>
  )
}

export function StreakBadge({ streak }: { streak: PlayerSeasonStats['streak'] }) {
  const reduced = useReducedMotion()
  if (!streak || streak.length < STREAK_MIN) return null
  const hot = streak.result === 'W'
  const Icon = hot ? Flame : ThumbsDown
  const label = hot ? `On fire: ${streak.length} wins in a row` : `Embarrasing: ${streak.length} losses in a row`

  return (
    <span
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-full py-0.5 pr-2 pl-1 font-mono text-[11px] font-semibold tabular-nums',
        hot
          ? 'bg-[linear-gradient(90deg,color-mix(in_srgb,var(--warn)_28%,transparent),color-mix(in_srgb,var(--neg)_14%,transparent))] text-warn shadow-[0_0_12px_color-mix(in_srgb,var(--warn)_35%,transparent)]'
          : 'bg-[color-mix(in_srgb,var(--neg)_16%,transparent)] text-neg'
      )}
    >
      <motion.span
        aria-hidden
        className="inline-grid"
        animate={
          reduced
            ? undefined
            : hot
              ? { scale: [1, 1.18, 0.95, 1.1, 1], rotate: [0, -6, 4, -3, 0] }
              : { rotate: [0, -14, 12, -8, 0, 0], y: [0, 0, 1, 0, 0, 0] } // a sad little flush
        }
        transition={{ duration: hot ? 1.4 : 2.2, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Icon className="size-3.5" strokeWidth={2.25} />
      </motion.span>
      <span className="sr-only">{label}</span>
      <span aria-hidden>
        {streak.length}
        {streak.result}
      </span>
    </span>
  )
}
