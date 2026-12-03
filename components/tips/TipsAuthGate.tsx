'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button, buttonVariants } from '@/components/ui/button'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { isParticipant, joinTournament } from '@/lib/tips/queries'
import { useTournament } from './TournamentShell'
import { CenterCard, Field, LoadState, Notice } from './ui'

function JoinCard({ onJoined }: { onJoined: () => void }) {
  const { t } = useT()
  const { tournament } = useTournament()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<'code' | 'other' | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setFailed(null)
    try {
      await joinTournament(tournament.slug, code.trim())
      onJoined()
    } catch (error) {
      // Only the function's own refusal means a bad code; anything else is a real fault.
      setFailed(String((error as { message?: string })?.message).includes('invalid code') ? 'code' : 'other')
      setBusy(false)
    }
  }

  return (
    <CenterCard title={t('joinTitle')} lead={t('joinLead', { name: tournament.name })}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t('joinCode')} value={code} onChange={e => setCode(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
        {failed && <Notice kind="error">{t(failed === 'code' ? 'errCode' : 'errGeneric')}</Notice>}
        <Button type="submit" disabled={busy}>{busy ? t('working') : t('join')}</Button>
      </form>
    </CenterCard>
  )
}

/** Session, then membership. `allowOutsiders` skips the membership step (reading the feed). */
export function TipsAuthGate({
  allowOutsiders = false,
  children,
}: {
  allowOutsiders?: boolean
  children: (user: { userId: string; participant: boolean; recheck: () => void }) => ReactNode
}) {
  const { t } = useT()
  const pathname = usePathname()
  const { tournament, locked } = useTournament()
  const session = useSession()
  const userId = session?.user.id
  const member = useLoad(userId ? `${tournament.id}:${userId}` : null, () => isParticipant(tournament.id, userId!))

  if (session === null) {
    return (
      <CenterCard title={t('signIn')} lead={t('needAccount')}>
        <Link href={`/tips/login?next=${encodeURIComponent(pathname)}`} className={buttonVariants()}>{t('signIn')}</Link>
      </CenterCard>
    )
  }
  if (!userId || member.data === undefined) return <LoadState failed={member.failed} reload={member.reload} />
  if (!member.data && !allowOutsiders) {
    return locked ? <p className="text-sm text-ink-2">{t('closedNotJoined')}</p> : <JoinCard onJoined={member.reload} />
  }
  return <>{children({ userId, participant: member.data, recheck: member.reload })}</>
}
