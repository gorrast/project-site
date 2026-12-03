'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { createProfile, fetchDisplayName } from '@/lib/tips/queries'
import { useT, type TextKey } from '@/lib/tips/text'
import { CenterCard, CONTAINER, Field, LoadState, Notice } from './ui'

// Sign-in pages, the email link page and the admin panel (its own login) stay open.
const OPEN = /^\/tips\/(login|auth\/.*|[^/]+\/admin)$/

/** For an account made outside /tips sign-up: the profile the rest of tips needs. */
function ProfileSetup({ userId, onDone }: { userId: string; onDone: () => void }) {
  const { t } = useT()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TextKey | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = name.trim()
    if (next.length < 2 || next.length > 40) return setError('errNameLength')
    setBusy(true)
    setError(null)
    try {
      await createProfile(userId, next)
      onDone()
    } catch (err) {
      // 23505: the unique index on lower(display_name)
      setError((err as { code?: string }).code === '23505' ? 'errNameTaken' : 'errGeneric')
      setBusy(false)
    }
  }

  return (
    <CenterCard title={t('setupTitle')} lead={t('setupLead')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t('displayName')} hint={t('displayNameHint')} value={name} onChange={e => setName(e.target.value)} maxLength={40} required />
        {error && <Notice kind="error">{t(error)}</Notice>}
        <Button type="submit" disabled={busy}>{busy ? t('working') : t('continue')}</Button>
      </form>
    </CenterCard>
  )
}

/** Sends visitors who are not signed in to /tips/login and back here afterwards, and asks accounts
 *  without a tips profile to create one before anything else. */
export function TipsSessionGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const session = useSession()
  const open = OPEN.test(pathname)
  const userId = session?.user.id
  const profile = useLoad(!open && userId ? `profile:${userId}` : null, () => fetchDisplayName(userId!))

  useEffect(() => {
    if (!open && session === null) router.replace(`/tips/login?next=${encodeURIComponent(pathname)}`)
  }, [open, session, pathname, router])

  if (open) return children
  if (!userId) return null
  if (profile.data === undefined) return <div className={CONTAINER}><LoadState failed={profile.failed} reload={profile.reload} /></div>
  if (profile.data === null) return <ProfileSetup userId={userId} onDone={profile.reload} />
  return children
}
