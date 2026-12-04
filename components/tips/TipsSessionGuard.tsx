'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { createProfile, fetchOwnNames } from '@/lib/tips/queries'
import { useT, type TextKey } from '@/lib/tips/text'
import { CenterCard, cleanNames, CONTAINER, LoadState, NameFields, Notice } from './ui'

// Sign-in pages, the email link page and the admin panel (its own login) stay open.
const OPEN = /^\/tips\/(login|auth\/.*|admin(\/[^/]+)?)$/

/** For an account made outside /tips sign-up: the profile the rest of tips needs. */
function ProfileSetup({ userId, onDone }: { userId: string; onDone: () => void }) {
  const { t } = useT()
  const [names, setNames] = useState({ first_name: '', last_name: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TextKey | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const clean = cleanNames(names)
    if (!clean) return setError('errNames')
    setBusy(true)
    setError(null)
    try {
      await createProfile(userId, clean)
      onDone()
    } catch {
      setError('errGeneric')
      setBusy(false)
    }
  }

  return (
    <CenterCard title={t('setupTitle')} lead={t('setupLead')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <NameFields value={names} onChange={setNames} />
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
  const profile = useLoad(!open && userId ? `profile:${userId}` : null, () => fetchOwnNames(userId!))

  useEffect(() => {
    if (!open && session === null) router.replace(`/tips/login?next=${encodeURIComponent(pathname)}`)
  }, [open, session, pathname, router])

  if (open) return children
  if (!userId) return null
  if (profile.data === undefined) return <div className={CONTAINER}><LoadState failed={profile.failed} reload={profile.reload} /></div>
  if (profile.data === null) return <ProfileSetup userId={userId} onDone={profile.reload} />
  return children
}
