'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AdminGate, type AdminAccount } from '@/components/AdminGate'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { call, type AdminData } from './api'
import { BonusTab } from './BonusTab'
import { ParticipantsTab } from './ParticipantsTab'
import { ResultsTab } from './ResultsTab'
import { TournamentTab } from './TournamentTab'

type Tab = 'results' | 'bonus' | 'participants' | 'tournament'

/** English only, like the other admin panels. */
export function TipsAdmin({ slug }: { slug: string }) {
  return <AdminGate eyebrow="Tips" role="tips_admin">{account => <Panel slug={slug} account={account} />}</AdminGate>
}

function Panel({ slug, account }: { slug: string; account: AdminAccount }) {
  const [data, setData] = useState<AdminData | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('results')

  const load = useCallback(() => call<AdminData>(slug).then(setData), [slug])
  useEffect(() => {
    call<AdminData>(slug).then(setData, (e: Error) => setError(e.message))
  }, [slug])

  if (!data) return <p role={error ? 'alert' : undefined} className={`py-12 text-sm ${error ? 'text-neg' : 'text-ink-3'}`}>{error || 'Loading…'}</p>

  const props = { slug, data, reload: load }
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 pt-[clamp(24px,5vw,48px)] pb-7">
        <div>
          <Link href="/tips/admin" className="mb-3 inline-block text-sm text-ink-2 hover:text-ink">← Admin overview</Link>
          <div className="mb-1.5 font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">Admin · {data.tournament.status}{data.locked && data.tournament.status === 'active' ? ' · locked' : ''}</div>
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">{data.tournament.name}</h1>
        </div>
        <Button variant="ghost" size="sm" onClick={account.signOut}>Sign out</Button>
      </div>
      <Segmented
        label="Admin sections" className="mb-8" value={tab} onChange={setTab}
        options={[
          { value: 'results', label: 'Results' },
          { value: 'bonus', label: 'Bonus answers' },
          { value: 'participants', label: 'Participants' },
          { value: 'tournament', label: 'Tournament' },
        ]}
      />
      {tab === 'results' && <ResultsTab {...props} />}
      {tab === 'bonus' && <BonusTab {...props} />}
      {tab === 'participants' && <ParticipantsTab {...props} />}
      {tab === 'tournament' && <TournamentTab {...props} />}
    </>
  )
}
