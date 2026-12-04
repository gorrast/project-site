'use client'

import Link from 'next/link'
import { SectionHeading } from '@/components/SectionHeading'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { fetchAnalysis, fetchJoinOrder, fetchLeaderboard, fetchPickCounts, fetchRankMoves } from '@/lib/tips/queries'
import { picksNeeded } from '@/lib/tips/standings'
import { cn } from '@/lib/utils'
import { ChanceChart } from './ChanceChart'
import { useTournament } from './TournamentShell'
import { LoadState } from './ui'

const NUM = 'px-2 text-right font-mono text-[13px] text-ink-2 tabular-nums'

function DoneCell({ done }: { done: boolean }) {
  const { t } = useT()
  return <TableCell className={cn(NUM, 'pr-5', done ? 'text-accent-text' : 'text-ink-3')}>{t(done ? 'picksDone' : 'picksNotDone')}</TableCell>
}

/** Places gained (▲) or lost (▼) since the standings before the latest matchday. */
function Move({ previous, rank }: { previous: number | undefined; rank: number }) {
  const { t } = useT()
  const n = previous === undefined ? 0 : previous - rank
  if (!n) return null
  const label = t(n > 0 ? 'moveUp' : 'moveDown', { n: Math.abs(n) })
  return (
    <span title={label} aria-label={label} className={cn('ml-1.5 text-[11px]', n > 0 ? 'text-pos' : 'text-neg')}>
      {n > 0 ? '▲' : '▼'}{Math.abs(n)}
    </span>
  )
}

export function Leaderboard() {
  const { t, points, percent } = useT()
  const { tournament, matches, stages, questions, locked } = useTournament()
  const userId = useSession()?.user.id
  const { data, failed, reload } = useLoad(`${tournament.id}:${locked}`, () => (locked ? fetchLeaderboard : fetchJoinOrder)(tournament.id))
  const counts = useLoad(locked ? null : `${tournament.id}`, () => fetchPickCounts(tournament.id)).data
  const needed = picksNeeded(matches, stages, questions)
  const isDone = (id: string) => (counts?.get(id) ?? 0) >= needed
  const analysis = useLoad(locked ? `${tournament.id}` : null, () => fetchAnalysis(tournament.id)).data
  const moves = useLoad(locked ? `${tournament.id}` : null, () => fetchRankMoves(tournament.id)).data
  const latest = analysis?.runs.at(-1)
  const chances = latest && analysis?.chances.get(latest.id)
  if (!data) return <LoadState failed={failed} reload={reload} />

  const played = matches.filter(m => m.home_score !== null).length
  const doneCount = data.filter(r => isDone(r.user_id)).length
  const caption = locked ? t('leaderboardLive', { played, total: matches.length }) : undefined
  return (
    <>
      <SectionHeading title={t('leaderboard')} caption={caption} />
      {data.length === 0 ? (
        <p className="text-sm text-ink-3">{t('nobodyYet')}</p>
      ) : (
        <>
          {!locked && counts && (
            <p className={cn('mb-4 font-mono text-sm tabular-nums', doneCount === data.length ? 'text-accent-text' : 'text-ink')}>
              {t('doneCount', { done: doneCount, total: data.length })}
            </p>
          )}
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <Table className={locked ? 'min-w-[520px]' : undefined}>
            <TableHeader>
              <TableRow>
                <TableHead className={cn('pl-5', moves?.size ? 'w-16' : 'w-10')}>#</TableHead>
                <TableHead className="bbc:w-full">{t('player')}</TableHead>
                {locked && (
                  <>
                    {/* Right after the name, so a phone shows it without scrolling. */}
                    <TableHead className="px-2 text-right">{t('total')}</TableHead>
                    {chances && <TableHead className="px-2 text-right">{t('winChance')}</TableHead>}
                    <TableHead className="px-2 text-right">{t('matchesCol')}</TableHead>
                    <TableHead className="px-2 text-right">{t('stagesCol')}</TableHead>
                    <TableHead className="px-2 text-right">{t('bonusCol')}</TableHead>
                    <TableHead className="pr-5 pl-2 text-right">{t('medalCol')}</TableHead>
                  </>
                )}
                {!locked && counts && <TableHead className="pr-5 text-right">{t('predictionsCol')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map(r => (
                // The link in the name stretches over the row, so the whole row opens the player's picks.
                <TableRow key={r.user_id} data-state={r.user_id === userId ? 'selected' : undefined} className="relative">
                  <TableCell className={cn('pl-5 font-mono text-[13px] whitespace-nowrap', locked && r.rank <= 3 ? 'text-ink' : 'text-ink-3')}>
                    {r.rank}
                    {locked && <Move previous={moves?.get(r.user_id)} rank={r.rank} />}
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-2">
                      {r.user_id === userId && <span className="size-2 rounded-full bg-accent" />}
                      {locked ? (
                        <Link href={`/tips/${tournament.slug}/predictions?player=${r.user_id}`} className="after:absolute after:inset-0">{r.display_name}</Link>
                      ) : r.display_name}
                    </span>
                  </TableCell>
                  {locked && (
                    <>
                      <TableCell className="px-2 text-right font-mono font-medium tabular-nums">{points(r.total)}</TableCell>
                      {chances && <TableCell className={NUM}>{chances.has(r.user_id) ? percent(chances.get(r.user_id)!.p_win) : '–'}</TableCell>}
                      <TableCell className={NUM}>{points(r.match_points)}</TableCell>
                      <TableCell className={NUM}>{points(r.advancement_points)}</TableCell>
                      <TableCell className={NUM}>{points(r.bonus_points)}</TableCell>
                      <TableCell className={cn(NUM, 'pr-5')}>{r.medal_points ? points(r.medal_points) : '–'}</TableCell>
                    </>
                  )}
                  {!locked && counts && <DoneCell done={isDone(r.user_id)} />}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </>
      )}
      {analysis && latest && <ChanceChart analysis={analysis} players={data} initial={userId} />}
    </>
  )
}
