'use client'

import Link from 'next/link'
import { SectionHeading } from '@/components/SectionHeading'
import { RevealHeading } from '@/components/ui/Motion'
import { useLoad } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { fetchCareer, fetchTournaments } from '@/lib/tips/queries'
import type { Tournament } from '@/lib/tips/types'
import { CareerTable } from './CareerTable'
import { CONTAINER, LoadState } from './ui'

async function load() {
  const [tournaments, career] = await Promise.all([fetchTournaments(), fetchCareer()])
  return { tournaments, career, loadedAt: Date.now() }
}

export function TipsHome() {
  const { t, date } = useT()
  const { data, failed, reload } = useLoad('home', load)

  const state = (tournament: Tournament, now: number) =>
    tournament.status === 'archived' ? t('archived')
    : new Date(tournament.prediction_deadline).getTime() <= now ? t('locked')
    : t('openUntil', { date: date(tournament.prediction_deadline) })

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
            {data.tournaments.length === 0 ? (
              <p className="text-sm text-ink-3">{t('noTournaments')}</p>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4">
                {data.tournaments.map(x => (
                  <li key={x.id}>
                    <Link href={`/tips/${x.slug}`} className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-accent hover:bg-surface-2">
                      <span className="font-display text-xl font-semibold tracking-[-0.02em]">{x.name}</span>
                      <span className="text-[13px] text-ink-3">{state(x, data.loadedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <SectionHeading title={t('career')} caption={t('careerCaption')} />
            <CareerTable rows={data.career} />
          </section>
        </div>
      )}
    </div>
  )
}
