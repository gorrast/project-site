'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, buttonVariants } from '@/components/ui/button'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { authErrorKey } from '@/lib/tips/auth'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { useT, type TextKey } from '@/lib/tips/text'
import { fetchDisplayName, renameProfile } from '@/lib/tips/queries'
import { CenterCard, Field, LoadState, Notice } from './ui'

type Result = { kind: 'error' | 'success'; text: TextKey }

function NameForm({ userId, current }: { userId: string; current: string }) {
  const { t } = useT()
  const [name, setName] = useState(current)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = name.trim()
    if (next.length < 2 || next.length > 40) return setResult({ kind: 'error', text: 'errNameLength' })
    setBusy(true)
    try {
      await renameProfile(userId, next)
      setResult({ kind: 'success', text: 'saved' })
    } catch (error) {
      // 23505: the unique index on lower(display_name)
      const taken = (error as { code?: string }).code === '23505'
      setResult({ kind: 'error', text: taken ? 'errNameTaken' : 'errGeneric' })
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t('displayName')} hint={t('displayNameHint')} value={name} onChange={e => setName(e.target.value)} maxLength={40} required />
      {result && <Notice kind={result.kind}>{t(result.text)}</Notice>}
      <Button type="submit" variant="secondary" disabled={busy || name.trim() === current}>{t('save')}</Button>
    </form>
  )
}

function PasswordForm({ email }: { email: string }) {
  const { t } = useT()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await createSupabaseBrowserClient().auth.updateUser({ password })
    setBusy(false)
    setResult(error ? { kind: 'error', text: authErrorKey(error) } : { kind: 'success', text: 'saved' })
    if (!error) setPassword('')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {/* Lets password managers file the new password under the right account. */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <Field label={t('newPassword')} hint={t('passwordHint')} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
      {result && <Notice kind={result.kind}>{t(result.text)}</Notice>}
      <Button type="submit" variant="secondary" disabled={busy}>{t('save')}</Button>
    </form>
  )
}

export function AccountForm() {
  const { t } = useT()
  const router = useRouter()
  const session = useSession()
  const userId = session?.user.id ?? null
  const name = useLoad(userId, () => fetchDisplayName(userId!))

  if (session === null) {
    return (
      <CenterCard title={t('account')} lead={t('notSignedIn')}>
        <Link href="/tips/login?next=/tips/account" className={buttonVariants()}>{t('signIn')}</Link>
      </CenterCard>
    )
  }
  return (
    <CenterCard title={t('account')} lead={session?.user.email}>
      {!session || name.data === undefined ? (
        <LoadState failed={name.failed} reload={name.reload} />
      ) : (
        <>
          {name.data !== null && <NameForm userId={session.user.id} current={name.data} />}
          <PasswordForm email={session.user.email ?? ''} />
          <Button
            variant="ghost"
            onClick={async () => {
              await createSupabaseBrowserClient().auth.signOut({ scope: 'local' })
              router.replace('/tips')
            }}
          >
            {t('signOut')}
          </Button>
        </>
      )}
    </CenterCard>
  )
}
