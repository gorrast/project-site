'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { SectionHeading } from '@/components/SectionHeading'
import { RevealHeading } from '@/components/ui/Motion'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { fetchHistory, fetchMyProgress, fetchTournaments } from '@/lib/tips/queries'
import type { Tournament } from '@/lib/tips/types'
import { CONTAINER, LoadState } from './ui'

async function load() {
  const [tournaments, history, progress] = await Promise.all([fetchTournaments(), fetchHistory(), fetchMyProgress()])
  return { tournaments, history, progress, loadedAt: Date.now() }
}

const CARD = 'flex flex-col gap-1.5 rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-accent hover:bg-surface-2'
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4'

export function TipsHome() {
  const { t, date, points } = useT()
  const userId = useSession()?.user.id
  const { data, failed, reload } = useLoad('home', load)

  const card = (tournament: Tournament, line: string, extra?: ReactNode) => (
    <li key={tournament.id}>
      <Link href={`/tips/${tournament.slug}`} className={CARD}>
        <span className="font-display text-xl font-semibold tracking-[-0.02em]">{tournament.name}</span>
        <span className="text-[13px] text-ink-3">{line}</span>
        {extra}
      </Link>
    </li>
  )

  /** Only while predictions are open and the player has joined. */
  const progress = (tournament: Tournament) => {
    const mine = data!.progress.get(tournament.id)
    if (!mine) return undefined
    const left = mine.needed - mine.picks
    return left > 0
      ? <span className="text-[13px] font-medium text-accent-text">{t('picksLeft', { left, total: mine.needed })}</span>
      : <span className="text-[13px] text-ink-2">{t('picksComplete')}</span>
  }

  const current = data?.tournaments.filter(x => x.status !== 'archived') ?? []
  const finished = data?.tournaments.filter(x => x.status === 'archived') ?? []
  const finish = (tournamentId: number) => {
    const rows = data!.history.filter(h => h.tournament_id === tournamentId)
    const mine = rows.find(h => h.user_id === userId)
    return mine
      ? t('yourFinish', { rank: mine.final_rank, count: rows.length, points: points(Number(mine.final_points)) })
      : t('notPlayed')
  }

  return (
    <div className={`${CONTAINER} pb-[120px]`}>
      <section className="flex flex-col gap-4 pt-[clamp(40px,8vw,72px)] pb-16">
        <RevealHeading as="h1" className="text-[clamp(40px,9vw,60px)] leading-none font-semibold tracking-[-0.035em]">
          Tips
        </RevealHeading>
        <p className="max-w-[640px] text-lg leading-[1.6] text-ink-2">{t('homeLead')}</p>
      </section>
      {!data ? (
        <LoadState failed={failed} reload={reload} />
      ) : (
        <div className="flex flex-col gap-20">
          <section>
            <SectionHeading title={t('tournaments')} />
            {current.length === 0 ? (
              <p className="text-sm text-ink-3">{t('noTournaments')}</p>
            ) : (
              <ul className={GRID}>
                {current.map(x =>
                  new Date(x.prediction_deadline).getTime() <= data.loadedAt
                    ? card(x, t('locked'))
                    : card(x, t('openUntil', { date: date(x.prediction_deadline) }), progress(x))
                )}
              </ul>
            )}
          </section>
          <section>
            <SectionHeading title={t('history')} />
            {finished.length === 0 ? (
              <p className="text-sm text-ink-3">{t('historyEmpty')}</p>
            ) : (
              <ul className={GRID}>{finished.map(x => card(x, finish(x.id)))}</ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
