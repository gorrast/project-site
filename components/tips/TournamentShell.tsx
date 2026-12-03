'use client'

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useLoad, usePassed } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { downloadExport, fetchTournament, type TournamentData } from '@/lib/tips/queries'
import type { Team } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
import { CONTAINER, LoadState, Notice } from './ui'

interface TournamentValue extends TournamentData {
  locked: boolean
  teamById: Map<number, Team>
  reload: () => void
}

const TournamentContext = createContext<TournamentValue | null>(null)

export function useTournament(): TournamentValue {
  const value = useContext(TournamentContext)
  if (!value) throw new Error('useTournament needs a TournamentShell above it')
  return value
}

function DownloadButton({ slug }: { slug: string }) {
  const { t } = useT()
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const download = () => {
    setState('busy')
    downloadExport(slug).then(() => setState('idle'), error => { console.error(error); setState('failed') })
  }
  return (
    <Button variant="secondary" size="sm" disabled={state === 'busy'} onClick={download}>
      {state === 'busy' ? t('working') : state === 'failed' ? t('retry') : t('downloadExcel')}
    </Button>
  )
}

export function TournamentShell({ slug, children }: { slug: string; children: ReactNode }) {
  const { t, longDate } = useT()
  const pathname = usePathname()
  const base = `/tips/${slug}`
  const isAdmin = pathname === `${base}/admin`
  // The admin page loads its own data: a draft is invisible to the browser's Supabase session.
  const { data, failed, reload } = useLoad(isAdmin ? null : slug, () => fetchTournament(slug))
  const passed = usePassed(data?.tournament.prediction_deadline)
  const value = useMemo(() => {
    if (!data) return null
    return {
      ...data,
      locked: passed || data.tournament.status === 'archived',
      teamById: new Map(data.teams.map(team => [team.id, team])),
      reload,
    }
  }, [data, passed, reload])

  if (isAdmin) return <div className={cn(CONTAINER, 'pb-[120px]')}>{children}</div>
  if (data === null) return <div className={cn(CONTAINER, 'py-12 text-sm text-ink-2')}>{t('notFound')}</div>
  if (!value) return <div className={CONTAINER}><LoadState failed={failed} reload={reload} /></div>

  const { tournament, locked } = value
  const state =
    tournament.status === 'archived' ? t('archived')
    : locked ? t('locked')
    : t('closesAt', { date: longDate(tournament.prediction_deadline) })
  const tabs = [
    { href: `${base}/predictions`, label: t('tabPredictions') },
    { href: `${base}/status`, label: t('tabStatus') },
    { href: `${base}/leaderboard`, label: t('tabLeaderboard') },
    { href: `${base}/social`, label: t('tabSocial') },
  ]
  return (
    <div className={cn(CONTAINER, 'pb-[120px]')}>
      <section className="flex flex-col gap-3.5 pt-[clamp(24px,5vw,48px)] pb-7">
        <div className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">{state}</div>
        <h1 className="text-[clamp(40px,9vw,60px)] leading-none font-semibold tracking-[-0.035em]">{tournament.name}</h1>
      </section>
      {tournament.status === 'archived' && (
        <div className="mb-7">
          <Notice kind="info">
            <span className="flex flex-wrap items-center justify-between gap-3">
              {t('archivedBanner')}
              <DownloadButton slug={slug} />
            </span>
          </Notice>
        </div>
      )}
      <nav aria-label={tournament.name} className="mb-10 flex overflow-x-auto overflow-y-hidden border-b border-line">
        {tabs.map(tab => {
          const active = pathname === tab.href
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                '-mb-px flex-none border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap',
                active ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </nav>
      <TournamentContext.Provider value={value}>{children}</TournamentContext.Provider>
    </div>
  )
}
