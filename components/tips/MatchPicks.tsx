'use client'

import type { Split } from '@/lib/tips/queries'
import { useT, type TextKey } from '@/lib/tips/text'
import type { Match, MatchPick, Picks, Points, Stage } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
import { useSourceLabel } from './Bracket'
import { PointsMark } from './PointsMark'
import { useTournament } from './TournamentShell'

export type Layout = 'group' | 'date'

const OPTIONS: { value: MatchPick; label: string }[] = [
  { value: '1', label: '1' },
  { value: 'X', label: 'X' },
  { value: '2', label: '2' },
]

/** How many open matches get the "best chance" mark. */
const BEST = 5

export const outcome = (m: Match): MatchPick => (m.home_score! > m.away_score! ? '1' : m.home_score! < m.away_score! ? '2' : 'X')

/** "1 45% · X 20% · 2 35%" of the players who picked the match. */
function SplitLine({ counts }: { counts: Partial<Record<MatchPick, number>> | undefined }) {
  const { t, percent } = useT()
  const total = OPTIONS.reduce((sum, o) => sum + (counts?.[o.value] ?? 0), 0)
  if (!total) return null
  return (
    <div aria-label={t('splitLabel')} className="font-mono text-[11px] text-ink-3 tabular-nums">
      {OPTIONS.map(o => `${o.label} ${percent(Math.round(((counts?.[o.value] ?? 0) / total) * 100) / 100)}`).join(' · ')}
    </div>
  )
}

/** What each pick is worth if right, by the scoring formula 0.5 × (1 + 2N − C) with C = players who made
 *  the same pick, and the open matches where it is worth the most. */
function pickValues(matches: Match[], picks: Picks, split: Split) {
  const sharing = (m: Match) => { const pick = picks.matches[m.id]; return pick ? split.matches[m.id]?.[pick] ?? 0 : 0 }
  const worth = (m: Match) => 0.5 * (1 + 2 * split.players - sharing(m))
  const open = matches.filter(m => m.stage === 'group' && m.home_score === null && sharing(m) > 0)
  const best = new Set(
    split.players > 1 ? [...open].sort((a, b) => worth(b) - worth(a) || a.kickoff.localeCompare(b.kickoff)).slice(0, BEST).map(m => m.id) : []
  )
  return { sharing, worth, best, players: split.players }
}

interface ListProps {
  layout: Layout
  picks: Picks
  points?: Points
  /** after the lock: how everyone picked */
  split?: Split
  onPick?: (match: Match, pick: MatchPick) => void
}

/** The group matches by group, or every match by kickoff. Read-only when there is no `onPick`. */
export function MatchPicks({ layout, picks, points, split, onPick }: ListProps) {
  const { t, weekday } = useT()
  const { matches, teams, locked } = useTournament()
  const values = split && pickValues(matches, picks, split)
  const row = (m: Match) => <Row key={m.id} m={m} layout={layout} picks={picks} points={points} split={split} values={values} onPick={onPick} />

  if (layout === 'group') {
    const groups = [...new Set(teams.map(x => x.group_letter))].sort()
    return (
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,440px),1fr))] gap-4">
        {groups.map(letter => (
          <section key={letter} className="min-w-0 rounded-2xl border border-line bg-surface">
            <h3 className="px-5 pt-4 pb-3 text-lg font-semibold tracking-[-0.01em]">{t('group', { letter })}</h3>
            <ul>{matches.filter(m => m.stage === 'group' && m.group_letter === letter).map(row)}</ul>
          </section>
        ))}
      </div>
    )
  }

  const days: Match[][] = []
  // Knockout fixtures only once predictions are locked; before that the list is for picking.
  const listed = locked ? matches : matches.filter(m => m.stage === 'group')
  for (const m of [...listed].sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.match_no - b.match_no)) {
    const last = days.at(-1)
    if (last && new Date(last[0].kickoff).toDateString() === new Date(m.kickoff).toDateString()) last.push(m)
    else days.push([m])
  }
  const played = (m: Match) => m.home_score !== null
  const next = listed.some(played) ? days.find(day => day.some(m => !played(m))) : undefined
  return (
    <>
      {next && <a href="#next" className="mb-8 block w-fit text-sm text-accent-text underline-offset-4 hover:underline">{t('nextMatches')} ↓</a>}
      <div className="flex flex-col gap-8">
        {days.map(day => (
          <section key={day[0].id} id={day === next ? 'next' : undefined} className="scroll-mt-24">
            <h3 className="mb-3 text-lg font-semibold tracking-[-0.01em] first-letter:uppercase">{weekday(day[0].kickoff)}</h3>
            <ul className="overflow-hidden rounded-2xl border border-line bg-surface [&>li:first-child]:border-t-0">{day.map(row)}</ul>
          </section>
        ))}
      </div>
    </>
  )
}

function Row({ m, layout, picks, points, split, values, onPick }: ListProps & {
  m: Match
  values: ReturnType<typeof pickValues> | undefined
}) {
  const { t, date, time, points: format } = useT()
  const { teamById, stages } = useTournament()
  const source = useSourceLabel()
  const pick = picks.matches[m.id]
  const played = m.home_score !== null
  const group = m.stage === 'group'
  const best = values?.best.has(m.id) ?? false
  // A knockout team is marked by whether the player picked it to get this far. Both teams in the
  // third-place match were semi-finalists.
  const reachedStage = (group ? undefined : m.stage === 'bronze' ? 'sf' : m.stage) as Stage | undefined
  const marked = !onPick && reachedStage !== undefined && stages.some(s => s.stage === reachedStage)

  const team = (which: 'home' | 'away') => {
    const id = m[`${which}_team_id`]
    const x = id === null ? undefined : teamById.get(id)
    if (!x) return <span className="text-ink-3">{group ? t('toBeDecided') : source(m[`${which}_source`])}</span>
    if (!marked) return <>{x.name}{x.fifa_rank && <span className="font-mono text-xs text-ink-3"> ({x.fifa_rank})</span>}</>
    const hit = picks.stages[reachedStage!]?.includes(x.id) ?? false
    const label = t(hit ? 'pickedToReach' : 'notPickedToReach')
    return (
      <span className={hit ? 'text-pos' : 'text-neg'} title={label}>
        {x.name}<span aria-hidden> {hit ? '✓' : '✗'}</span><span className="sr-only"> ({label})</span>
        {x.fifa_rank && <span className="font-mono text-xs text-ink-3"> ({x.fifa_rank})</span>}
      </span>
    )
  }
  const stageLabel = group ? t('group', { letter: m.group_letter ?? '' }) : t((m.stage === 'bronze' ? 'title_bronze_match' : `title_${m.stage}`) as TextKey)

  return (
    <li className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-5 py-3', best && 'bg-accent-soft')}>
      <div className="flex min-w-0 flex-1 basis-56 gap-4">
        {layout === 'date' && <span className="w-11 shrink-0 pt-px font-mono text-[13px] text-ink-3 tabular-nums">{time(m.kickoff)}</span>}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm">{team('home')} <span className="text-ink-3">–</span> {team('away')}</span>
          <span className="text-xs text-ink-3">{layout === 'date' ? stageLabel : date(m.kickoff)}</span>
          {split && group && <SplitLine counts={split.matches[m.id]} />}
          {values && pick && !played && (
            <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
              <span>{t('sharedBy', { n: values.sharing(m), total: values.players })}</span>
              <span className={best ? 'font-medium text-ink' : undefined}>· {t('worthIfRight', { points: format(values.worth(m)) })}</span>
              {best && <span className="rounded-full border border-accent px-2 py-px text-[11px] font-medium text-ink">{t('bestChance')}</span>}
            </span>
          )}
        </div>
      </div>
      {onPick && group ? (
        <div role="group" aria-label={[m.home_team_id, m.away_team_id].map(id => (id === null ? '?' : teamById.get(id)?.name ?? '?')).join(' – ')} className="flex gap-1.5">
          {OPTIONS.map(o => (
            <button
              key={o.value}
              type="button"
              aria-pressed={pick === o.value}
              onClick={() => o.value !== pick && onPick(m, o.value)}
              className={cn(
                'h-8 w-10 cursor-pointer rounded-full border font-mono text-[13px] transition-colors',
                pick === o.value ? 'border-accent bg-accent-soft text-ink' : 'border-line-strong text-ink-2 hover:bg-surface-2'
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-4 font-mono text-[13px] tabular-nums">
          <span className="text-ink-3">
            {played && `${m.home_score}–${m.away_score}`}
            {m.home_pens !== null && ` (${m.home_pens}–${m.away_pens} ${t('afterPens')})`}
          </span>
          {group && (
            <>
              <span className={cn('w-4 text-center', !pick ? 'text-ink-3' : played && outcome(m) === pick ? 'text-pos' : played ? 'text-neg' : 'text-ink')}>
                {pick ?? '–'}
              </span>
              <PointsMark value={played ? points?.matches[m.id] ?? 0 : undefined} />
            </>
          )}
        </div>
      )}
    </li>
  )
}
