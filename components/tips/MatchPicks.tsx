'use client'

import { useT } from '@/lib/tips/text'
import type { Split } from '@/lib/tips/queries'
import type { Match, MatchPick, Picks, Points } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
import { PointsMark } from './PointsMark'
import { useTournament } from './TournamentShell'

const OPTIONS: { value: MatchPick; label: string }[] = [
  { value: '1', label: '1' },
  { value: 'X', label: 'X' },
  { value: '2', label: '2' },
]

export const outcome = (m: Match): MatchPick => (m.home_score! > m.away_score! ? '1' : m.home_score! < m.away_score! ? '2' : 'X')

/** "1 45% · X 20% · 2 35%" of the players who picked the match. */
export function SplitLine({ counts }: { counts: Partial<Record<MatchPick, number>> | undefined }) {
  const { t, percent } = useT()
  const total = OPTIONS.reduce((sum, o) => sum + (counts?.[o.value] ?? 0), 0)
  if (!total) return null
  return (
    <div aria-label={t('splitLabel')} className="font-mono text-[11px] text-ink-3 tabular-nums">
      {OPTIONS.map(o => `${o.label} ${percent(Math.round(((counts?.[o.value] ?? 0) / total) * 100) / 100)}`).join(' · ')}
    </div>
  )
}

export function MatchPicks({ picks, points, split, onPick }: {
  picks: Picks
  points?: Points
  split?: Split
  onPick?: (match: Match, pick: MatchPick) => void
}) {
  const { t, date } = useT()
  const { matches, teams, teamById } = useTournament()
  const groups = [...new Set(teams.map(x => x.group_letter))].sort()

  const label = (id: number | null) => {
    const team = id === null ? undefined : teamById.get(id)
    if (!team) return <span className="text-ink-3">{t('toBeDecided')}</span>
    return (
      <>
        {team.name} {team.fifa_rank && <span className="font-mono text-xs text-ink-3">({team.fifa_rank})</span>}
      </>
    )
  }

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,440px),1fr))] gap-4">
      {groups.map(letter => (
        <section key={letter} className="min-w-0 rounded-2xl border border-line bg-surface">
          <h3 className="px-5 pt-4 pb-3 text-lg font-semibold tracking-[-0.01em]">{t('group', { letter })}</h3>
          <ul>
            {matches.filter(m => m.stage === 'group' && m.group_letter === letter).map(m => {
              const pick = picks.matches[m.id]
              const played = m.home_score !== null
              const names = [m.home_team_id, m.away_team_id].map(id => { const x = id === null ? undefined : teamById.get(id); return x ? x.name : '?' })
              return (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-5 py-3">
                  <div className="min-w-0 flex-1 basis-44">
                    <div className="text-sm">
                      {label(m.home_team_id)} <span className="text-ink-3">–</span> {label(m.away_team_id)}
                    </div>
                    <div className="text-xs text-ink-3">{date(m.kickoff)}</div>
                    {split && <SplitLine counts={split.matches[m.id]} />}
                  </div>
                  {onPick ? (
                    <div role="group" aria-label={names.join(' – ')} className="flex gap-1.5">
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
                      <span className="text-ink-3">{played ? `${m.home_score}–${m.away_score}` : ''}</span>
                      <span className={cn('w-4 text-center', !pick ? 'text-ink-3' : played && outcome(m) === pick ? 'text-pos' : played ? 'text-neg' : 'text-ink')}>
                        {pick ?? '–'}
                      </span>
                      <PointsMark value={played ? points?.matches[m.id] ?? 0 : undefined} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
