'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { authErrorKey, safeNext } from '@/lib/tips/auth'
import { useLoad } from '@/lib/tips/hooks'
import { fetchSignupsOpen } from '@/lib/tips/queries'
import { useT, type TextKey } from '@/lib/tips/text'
import { CenterCard, cleanNames, Field, NameFields, Notice } from './ui'

type Mode = 'signIn' | 'signUp' | 'forgot'

export function AuthForm() {
  const { t } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const [mode, setMode] = useState<Mode>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [names, setNames] = useState({ first_name: '', last_name: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TextKey | null>(null)
  const [sent, setSent] = useState(false)
  // Unknown counts as open; the database refuses a sign-up when it is closed anyway.
  const signupsOpen = useLoad('signups', fetchSignupsOpen).data !== false

  const go = (next: Mode) => {
    setMode(next)
    setError(null)
    setSent(false)
  }

  async function act(): Promise<TextKey | null> {
    const { auth } = createSupabaseBrowserClient()
    if (mode === 'signIn') {
      const { error } = await auth.signInWithPassword({ email, password })
      if (error) return authErrorKey(error)
      router.replace(safeNext(params.get('next')))
      return null
    }
    const emailRedirectTo = `${window.location.origin}/tips`
    if (mode === 'forgot') {
      const { error } = await auth.resetPasswordForEmail(email, { redirectTo: emailRedirectTo })
      if (error) return authErrorKey(error)
    } else {
      const clean = cleanNames(names)
      if (!clean) return 'errNames'
      if (!(await fetchSignupsOpen())) return 'signupsClosed'
      const { error } = await auth.signUp({ email, password, options: { data: clean, emailRedirectTo } })
      if (error) return authErrorKey(error)
    }
    setSent(true)
    return null
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setError(await act().catch(() => 'errGeneric' as const))
    setBusy(false)
  }

  if (sent) {
    return (
      <CenterCard title={t(mode === 'signUp' ? 'signUp' : 'recoverTitle')}>
        <Notice kind="success">{t(mode === 'signUp' ? 'checkMail' : 'checkMailReset', { email })}</Notice>
        <Button variant="ghost" onClick={() => go('signIn')}>{t('signIn')}</Button>
      </CenterCard>
    )
  }

  const title = { signIn: t('signIn'), signUp: t('signUp'), forgot: t('recoverTitle') }[mode]
  const action = { signIn: t('signIn'), signUp: t('signUp'), forgot: t('sendReset') }[mode]
  return (
    <CenterCard title={title}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {mode === 'signUp' && (
          <NameFields value={names} onChange={setNames} />
        )}
        <Field label={t('email')} type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required />
        {mode !== 'forgot' && (
          <Field
            label={t('password')}
            hint={mode === 'signUp' ? t('passwordHint') : undefined}
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
            minLength={mode === 'signUp' ? 8 : undefined}
            required
          />
        )}
        {error && <Notice kind="error">{t(error)}</Notice>}
        <Button type="submit" disabled={busy}>{busy ? t('working') : action}</Button>
      </form>
      <div className="flex flex-col items-start">
        {mode === 'signIn' && (signupsOpen
          ? <Button variant="ghost" size="sm" onClick={() => go('signUp')}>{t('toSignUp')}</Button>
          : <p className="px-3 py-1.5 text-[13px] text-ink-3">{t('signupsClosed')}</p>)}
        {mode === 'signIn' && <Button variant="ghost" size="sm" onClick={() => go('forgot')}>{t('forgot')}</Button>}
        {mode !== 'signIn' && <Button variant="ghost" size="sm" onClick={() => go('signIn')}>{t('toSignIn')}</Button>}
      </div>
    </CenterCard>
  )
}
