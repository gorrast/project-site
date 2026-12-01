'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { authErrorKey, safeNext } from '@/lib/tips/auth'
import { useT, type TextKey } from '@/lib/tips/i18n'
import { isNameTaken } from '@/lib/tips/queries'
import { CenterCard, Field, Notice } from './ui'

type Mode = 'signIn' | 'signUp' | 'forgot'

export function AuthForm() {
  const { t } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const [mode, setMode] = useState<Mode>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TextKey | null>(null)
  const [sent, setSent] = useState(false)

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
      const displayName = name.trim()
      if (displayName.length < 2 || displayName.length > 40) return 'errNameLength'
      if (await isNameTaken(displayName)) return 'errNameTaken'
      const { error } = await auth.signUp({ email, password, options: { data: { display_name: displayName }, emailRedirectTo } })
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
          <Field label={t('displayName')} hint={t('displayNameHint')} value={name} onChange={e => setName(e.target.value)} autoComplete="nickname" maxLength={40} required />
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
        {mode === 'signIn' && <Button variant="ghost" size="sm" onClick={() => go('signUp')}>{t('toSignUp')}</Button>}
        {mode === 'signIn' && <Button variant="ghost" size="sm" onClick={() => go('forgot')}>{t('forgot')}</Button>}
        {mode !== 'signIn' && <Button variant="ghost" size="sm" onClick={() => go('signIn')}>{t('toSignIn')}</Button>}
      </div>
    </CenterCard>
  )
}
