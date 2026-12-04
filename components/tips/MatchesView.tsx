'use client'

import { SectionHeading } from '@/components/SectionHeading'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { fetchParticipants, fetchPicks, fetchPoints, fetchSplit } from '@/lib/tips/queries'
import { useT, type TextKey } from '@/lib/tips/text'
import type { Match } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
import { useSourceLabel } from './Bracket'
import { outcome, SplitLine } from './MatchPicks'
import { PointsMark } from './PointsMark'
import { useTournament } from './TournamentShell'
import { LoadState } from './ui'

const BEST = 5

/** Every match by kickoff. After the lock: how everyone picked, and what the player's own pick is worth. */
export function MatchesView() {
  const { t, time, weekday, points: format } = useT()
  const { tournament, matches, teamById, locked } = useTournament()
  const source = useSourceLabel()
  const userId = useSession()?.user.id
  const tid = tournament.id
  const { data, failed, reload } = useLoad(userId ? `${tid}:${userId}:${locked}` : null, async () => {
    const people = await fetchParticipants(tid)
    const joined = people.some(p => p.user_id === userId)
    const [picks, points, split] = await Promise.all([
      joined ? fetchPicks(tid, userId!) : null,
      joined && locked ? fetchPoints(tid, userId!) : null,
      locked ? fetchSplit(tid, people.length) : null,
    ])
    return { picks, points, split, players: people.length }
  })
  if (!data) return <LoadState failed={failed} reload={reload} />
  if (matches.length === 0) return <p className="text-sm text-ink-3">{t('noMatches')}</p>

  const { picks, points, split, players } = data
  const played = (m: Match) => m.home_score !== null
  // Spreadsheet formula: 0.5 × (1 + 2N − C), C = players with the same pick, the player included.
  const sharing = (m: Match) => (picks?.matches[m.id] ? split?.matches[m.id]?.[picks.matches[m.id]] ?? 0 : 0)
  const worth = (m: Match) => 0.5 * (1 + 2 * players - sharing(m))
  const open = matches.filter(m => m.stage === 'group' && !played(m) && sharing(m) > 0)
  const best = new Set(
    players > 1 ? [...open].sort((a, b) => worth(b) - worth(a) || a.kickoff.localeCompare(b.kickoff)).slice(0, BEST).map(m => m.id) : []
  )

  const days: Match[][] = []
  for (const m of [...matches].sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.match_no - b.match_no)) {
    const last = days.at(-1)
    if (last && new Date(last[0].kickoff).toDateString() === new Date(m.kickoff).toDateString()) last.push(m)
    else days.push([m])
  }
  const next = matches.some(played) ? days.find(day => day.some(m => !played(m))) : undefined

  const side = (m: Match, which: 'home' | 'away') => {
    const id = m[`${which}_team_id`]
    const team = id === null ? undefined : teamById.get(id)
    return team ? team.name : <span className="text-ink-3">{source(m[`${which}_source`])}</span>
  }
  const stageLabel = (m: Match) =>
    m.stage === 'group' ? t('group', { letter: m.group_letter ?? '' })
    : t((m.stage === 'bronze' ? 'title_bronze_match' : `title_${m.stage}`) as TextKey)

  const row = (m: Match) => {
    const pick = picks?.matches[m.id]
    const isBest = best.has(m.id)
    return (
      <li key={m.id} className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-t border-line px-5 py-3 first:border-t-0', isBest && 'bg-accent-soft')}>
        <div className="flex min-w-0 flex-1 basis-60 gap-4">
          <span className="w-11 shrink-0 pt-px font-mono text-[13px] text-ink-3 tabular-nums">{time(m.kickoff)}</span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm">{side(m, 'home')} <span className="text-ink-3">–</span> {side(m, 'away')}</span>
            <span className="text-xs text-ink-3">{stageLabel(m)}</span>
            {split && m.stage === 'group' && <SplitLine counts={split.matches[m.id]} />}
            {pick && (
              <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
                <span className={cn(played(m) && (outcome(m) === pick ? 'text-pos' : 'text-neg'))}>{t('yourPick', { pick })}</span>
                {split && !played(m) && (
                  <>
                    <span className="text-ink-3">· {t('sharedBy', { n: sharing(m), total: players })}</span>
                    <span className={isBest ? 'font-medium text-ink' : 'text-ink-3'}>· {t('worthIfRight', { points: format(worth(m)) })}</span>
                  </>
                )}
                {isBest && <span className="rounded-full border border-accent px-2 py-px text-[11px] font-medium text-ink">{t('bestChance')}</span>}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-4 font-mono text-[13px] tabular-nums">
          {played(m) && (
            <span>
              {m.home_score}–{m.away_score}
              {m.home_pens !== null && <span className="text-ink-3"> ({m.home_pens}–{m.away_pens} {t('afterPens')})</span>}
            </span>
          )}
          {points && pick && played(m) && <PointsMark value={points.matches[m.id] ?? 0} />}
        </div>
      </li>
    )
  }

  return (
    <>
      <SectionHeading title={t('tabMatches')} caption={t(split ? 'matchesLockedCaption' : 'matchesCaption')} />
      {next && <a href="#next" className="mb-8 inline-block text-sm text-accent-text underline-offset-4 hover:underline">{t('nextMatches')} ↓</a>}
      <div className="flex flex-col gap-8">
        {days.map(day => (
          <section key={day[0].id} id={day === next ? 'next' : undefined} className="scroll-mt-24">
            <h3 className="mb-3 text-lg font-semibold tracking-[-0.01em] first-letter:uppercase">{weekday(day[0].kickoff)}</h3>
            <ul className="overflow-hidden rounded-2xl border border-line bg-surface">{day.map(row)}</ul>
          </section>
        ))}
      </div>
    </>
  )
}
