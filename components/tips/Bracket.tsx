'use client'

import { useT, type TextKey } from '@/lib/tips/text'
import type { Match } from '@/lib/tips/types'
import { matchCodes } from '@/lib/tips/codes'
import { cn } from '@/lib/utils'
import { useTournament } from './TournamentShell'

const ROUNDS: Match['stage'][] = ['r32', 'r16', 'qf', 'sf', 'final']

/** Matches of each round in drawing order: a match sits next to the two that feed it. */
function columns(matches: Match[]): Match[][] {
  const byNo = new Map(matches.map(m => [m.match_no, m]))
  const feeders = (m: Match) =>
    [m.home_source, m.away_source].flatMap(s => { const x = s?.startsWith('W') ? byNo.get(Number(s.slice(1))) : undefined; return x ? [x] : [] })
  const rounds = ROUNDS.map(stage => matches.filter(m => m.stage === stage)).filter(r => r.length > 0)
  let current = rounds.at(-1) ?? []
  const ordered = [current]
  for (const round of rounds.slice(0, -1).reverse()) {
    const next = current.flatMap(feeders)
    // Wiring missing or incomplete: fall back to match order, so that no match disappears.
    current = next.length === round.length ? next : round
    ordered.unshift(current)
  }
  return ordered
}

/** "Winner A", "Loser 61": where a knockout team will come from, until it is known. */
export function useSourceLabel() {
  const { t } = useT()
  const { matches } = useTournament()
  const codes = matchCodes(matches)
  return (s: string | null) => {
    if (!s) return t('toBeDecided')
    const rest = s.slice(1)
    const code = codes.get(Number(rest)) ?? rest
    if (s[0] === 'W') return t('winnerOfMatch', { no: code })
    if (s[0] === 'L') return t('loserOfMatch', { no: code })
    if (s[0] === '1') return t('winnerOfGroup', { group: rest })
    if (s[0] === '2') return t('runnerUpOfGroup', { group: rest })
    return s
  }
}

export function Bracket() {
  const { t, date } = useT()
  const { matches, teamById } = useTournament()
  const codes = matchCodes(matches)
  const source = useSourceLabel()

  const card = (m: Match) => {
    const side = (which: 'home' | 'away') => {
      const id = m[`${which}_team_id`]
      const team = id === null ? undefined : teamById.get(id)
      const score = m[`${which}_score`]
      const pens = m[`${which}_pens`]
      const other = which === 'home' ? 'away' : 'home'
      const won = score !== null && (score - m[`${other}_score`]! || (pens ?? 0) - (m[`${other}_pens`] ?? 0)) > 0
      return (
        <div className="flex items-baseline justify-between gap-3">
          <span className={cn('min-w-0 truncate text-sm', !team ? 'text-ink-3' : won ? 'font-medium text-ink' : 'text-ink-2')}>
            {team ? team.name : source(m[`${which}_source`])}
          </span>
          <span className={cn('font-mono text-[13px] whitespace-nowrap tabular-nums', won ? 'text-ink' : 'text-ink-3')}>
            {score ?? ''}{pens !== null && ` (${pens})`}
          </span>
        </div>
      )
    }
    return (
      <li key={m.id} className="flex flex-col gap-1 rounded-[10px] border border-line bg-surface px-3.5 py-2.5">
        {side('home')}
        {side('away')}
        <div className="font-mono text-[11px] text-ink-3">{codes.get(m.match_no)} · {date(m.kickoff)}</div>
      </li>
    )
  }

  const bronze = matches.filter(m => m.stage === 'bronze')
  return (
    <div className="flex gap-4 overflow-x-auto pb-2">
      {columns(matches).map((round, i, all) => (
        <section key={i} className="flex min-w-56 flex-1 flex-col">
          <h2 className="mb-3 font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase">{t(`title_${round[0]?.stage ?? 'final'}` as TextKey)}</h2>
          <ul className="flex flex-1 flex-col justify-around gap-3">{round.map(card)}</ul>
          {i === all.length - 1 && bronze.length > 0 && (
            <>
              <h2 className="mt-6 mb-3 font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase">{t('title_bronze_match')}</h2>
              <ul>{bronze.map(card)}</ul>
            </>
          )}
        </section>
      ))}
    </div>
  )
}
