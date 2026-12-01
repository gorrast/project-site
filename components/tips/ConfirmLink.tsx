'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, buttonVariants } from '@/components/ui/button'
import Link from 'next/link'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { authErrorKey } from '@/lib/tips/auth'
import { useT, type TextKey } from '@/lib/tips/i18n'
import { CenterCard, Notice } from './ui'

/** Target of the links in the confirm and recovery emails. The token is spent on a button press, not on
 *  page load: Hotmail and other scanners open every link, which would use it up before the reader does. */
export function ConfirmLink() {
  const { t } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const token_hash = params.get('token_hash')
  const type = params.get('type')
  const recovery = type === 'recovery'
  const valid = token_hash && (type === 'email' || recovery)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TextKey | null>(valid ? null : 'errLink')

  async function confirm() {
    if (!valid) return
    setBusy(true)
    setError(null)
    const { error } = await createSupabaseBrowserClient().auth.verifyOtp({ token_hash, type: recovery ? 'recovery' : 'email' })
    setBusy(false)
    if (error) setError(authErrorKey(error))
    else router.replace(recovery ? '/tips/account' : '/tips')
  }

  return (
    <CenterCard title={t(recovery ? 'recoverTitle' : 'confirmTitle')} lead={t(recovery ? 'recoverLead' : 'confirmLead')}>
      {error && <Notice kind="error">{t(error)}</Notice>}
      {error === 'errLink' ? (
        <Link href="/tips/login" className={buttonVariants({ variant: 'secondary' })}>{t('signIn')}</Link>
      ) : (
        <Button onClick={confirm} disabled={busy}>{busy ? t('working') : t('continue')}</Button>
      )}
    </CenterCard>
  )
}
