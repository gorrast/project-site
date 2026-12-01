'use client'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useT } from '@/lib/tips/i18n'
import { groupStandings } from '@/lib/tips/standings'
import { cn } from '@/lib/utils'
import { useTournament } from './TournamentShell'

const NUM = 'px-2 text-right font-mono text-[13px] tabular-nums'

export function GroupTables() {
  const { t, teamName, date } = useT()
  const { tournament, teams, teamById, matches } = useTournament()
  const letters = [...new Set(teams.map(x => x.group_letter))].sort()
  const name = (id: number | null) => { const team = id === null ? undefined : teamById.get(id); return team ? teamName(team) : t('toBeDecided') }

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,420px),1fr))] gap-4">
        {letters.map(letter => {
          const inGroup = matches.filter(m => m.stage === 'group' && m.group_letter === letter)
          const table = groupStandings(teams.filter(x => x.group_letter === letter).map(x => x.id), inGroup)
          return (
            <section key={letter} className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
              <h2 className="px-5 pt-4 pb-1 text-lg font-semibold tracking-[-0.01em]">{t('group', { letter })}</h2>
              <Table className="min-w-[360px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-full pl-5">{t('team')}</TableHead>
                    <TableHead className="px-2 text-right">{t('played')}</TableHead>
                    <TableHead className="px-2 text-right">{t('wonDrawnLost')}</TableHead>
                    <TableHead className="px-2 text-right">{t('goals')}</TableHead>
                    <TableHead className="pr-5 pl-2 text-right">{t('pts')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {table.map((row, i) => (
                    <TableRow key={row.teamId}>
                      <TableCell className={cn('pl-5 font-medium', i >= tournament.advance_per_group && 'text-ink-2')}>{name(row.teamId)}</TableCell>
                      <TableCell className={cn(NUM, 'text-ink-2')}>{row.played}</TableCell>
                      <TableCell className={cn(NUM, 'text-ink-2')}>{row.won}-{row.drawn}-{row.lost}</TableCell>
                      <TableCell className={cn(NUM, 'text-ink-2')}>{row.scored}–{row.conceded}</TableCell>
                      <TableCell className={cn(NUM, 'pr-5 font-medium')}>{row.points}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ul className="border-t border-line py-2">
                {inGroup.map(m => (
                  <li key={m.id} className="flex items-baseline justify-between gap-4 px-5 py-1 text-[13px]">
                    <span className="min-w-0">{name(m.home_team_id)} <span className="text-ink-3">–</span> {name(m.away_team_id)}</span>
                    <span className="font-mono whitespace-nowrap tabular-nums">
                      {m.home_score === null ? <span className="text-xs text-ink-3">{date(m.kickoff)}</span> : `${m.home_score}–${m.away_score}`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      <p className="mt-4 text-[13px] text-ink-3">{t('standingsNote')}</p>
    </>
  )
}
