'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, buttonVariants } from '@/components/ui/button'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { authErrorKey } from '@/lib/tips/auth'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { useT, type TextKey } from '@/lib/tips/text'
import { fetchOwnNames, renameProfile, type Names } from '@/lib/tips/queries'
import { CenterCard, cleanNames, Field, LoadState, NameFields, Notice } from './ui'

type Result = { kind: 'error' | 'success'; text: TextKey }

function NameForm({ userId, current }: { userId: string; current: Names }) {
  const { t } = useT()
  const [names, setNames] = useState(current)
  const [saved, setSaved] = useState(current)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const clean = cleanNames(names)
  const unchanged = clean?.first_name === saved.first_name && clean?.last_name === saved.last_name

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!clean) return setResult({ kind: 'error', text: 'errNames' })
    setBusy(true)
    try {
      await renameProfile(userId, clean)
      setSaved(clean)
      setResult({ kind: 'success', text: 'saved' })
    } catch {
      setResult({ kind: 'error', text: 'errGeneric' })
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <NameFields value={names} onChange={setNames} />
      {result && <Notice kind={result.kind}>{t(result.text)}</Notice>}
      <Button type="submit" variant="secondary" disabled={busy || unchanged}>{t('save')}</Button>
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
  const name = useLoad(userId, () => fetchOwnNames(userId!))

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
