'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'

/** Roles live in app_metadata.roles, which only the service key can write. god passes every gate
 *  but only after a two-step login; the API checks the same (api/admin_auth.py). */
export type AdminRole = 'tips_admin' | 'kivra_admin'

export interface AdminAccount {
  email: string
  signOut: () => Promise<void>
}

const auth = () => createSupabaseBrowserClient().auth

function Card({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[calc(100dvh-64px)] items-center justify-center px-4 py-12">
      <div className="w-full max-w-[400px] rounded-2xl border border-line bg-surface p-[clamp(16px,4vw,24px)]">
        <div className="mb-1.5 font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">{eyebrow}</div>
        <h1 className="mb-6 text-[26px] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        <div className="flex flex-col gap-4">{children}</div>
      </div>
    </div>
  )
}

function Field({ label, ...props }: React.ComponentProps<'input'> & { label: string }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-2">{label}</label>
      <Input id={id} {...props} />
    </div>
  )
}

function ErrorNote({ text }: { text: string }) {
  return <div role="alert" className="rounded-[10px] bg-[color-mix(in_srgb,var(--neg)_12%,transparent)] px-3.5 py-3 text-[13px] text-neg">{text}</div>
}

/** Runs `action`, shows its error message, and keeps the button busy meanwhile. */
function useSubmit() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = (action: () => Promise<string | void>) => async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const message = await action()
      if (message) setError(message)
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.")
    }
    setBusy(false)
  }
  return { busy, error, submit }
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, submit } = useSubmit()
  const signIn = submit(async () => {
    const { error } = await auth().signInWithPassword({ email, password })
    if (error) return 'Sign-in failed. Check the email and password.'
  })
  return (
    <form onSubmit={signIn} className="flex flex-col gap-4">
      <Field label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required />
      <Field label="Password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required />
      {error && <ErrorNote text={error} />}
      <Button type="submit" disabled={busy} className="mt-2">{busy ? 'Signing in…' : 'Sign in'}</Button>
    </form>
  )
}

/** The authenticator code step. With no verified authenticator yet, it sets one up first. Success
 *  replaces the session with a two-step one, which the gate picks up by itself. */
function TwoStep() {
  const [factorId, setFactorId] = useState<string | null>(null)
  const [qr, setQr] = useState<{ svg: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const { busy, error, submit } = useSubmit()
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let current = true
    ;(async () => {
      const { mfa } = auth()
      const { data, error } = await mfa.listFactors()
      if (error) throw error
      const verified = data.totp[0]
      if (verified) return current && setFactorId(verified.id)
      // An abandoned setup leaves an unverified authenticator behind; start over cleanly.
      for (const factor of data.all.filter(f => f.factor_type === 'totp')) await mfa.unenroll({ factorId: factor.id })
      const enrolled = await mfa.enroll({ factorType: 'totp' })
      if (enrolled.error) throw enrolled.error
      if (!current) return
      setFactorId(enrolled.data.id)
      setQr({ svg: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret })
    })().catch(() => current && setLoadError("Couldn't start the two-step login. Reload the page to try again."))
    return () => {
      current = false
    }
  }, [])

  const verify = submit(async () => {
    const { error } = await auth().mfa.challengeAndVerify({ factorId: factorId!, code: code.trim() })
    if (error) return 'That code did not work. Check the time on your phone and try a fresh code.'
  })

  if (loadError) return <ErrorNote text={loadError} />
  if (!factorId) return <p className="text-sm text-ink-3">Loading…</p>
  return (
    <form onSubmit={verify} className="flex flex-col gap-4">
      {qr ? (
        <>
          <p className="text-sm text-ink-2">This account needs a two-step login. Scan the code with an authenticator app, then enter the six digits it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL from Supabase */}
          <img src={qr.svg} alt="QR code for the authenticator app" className="size-44 self-center rounded-lg bg-white p-2" />
          <p className="text-xs break-all text-ink-3">Or enter this key by hand: <span className="font-mono">{qr.secret}</span></p>
        </>
      ) : (
        <p className="text-sm text-ink-2">Enter the six digits from your authenticator app.</p>
      )}
      <Field label="Code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} required />
      {error && <ErrorNote text={error} />}
      <Button type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</Button>
    </form>
  )
}

/**
 * Admin pages: a Supabase sign-in, then the account must hold `role` or god (`null` = god only).
 * The page's own requests carry the session in the cookie the browser client keeps.
 */
export function AdminGate({
  eyebrow,
  role,
  children,
}: {
  eyebrow: string
  role: AdminRole | null
  children: (account: AdminAccount) => ReactNode
}) {
  const [session, setSession] = useState<Session | null>()
  // Keyed by token, so a new sign-in never inherits the previous session's level.
  const [level, setLevel] = useState<{ token: string; aal: string | null } | null>(null)

  useEffect(() => {
    const { data } = auth().onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) return
    const token = session.access_token
    auth().mfa.getAuthenticatorAssuranceLevel().then(({ data }) => setLevel({ token, aal: data?.currentLevel ?? null }))
  }, [session])
  const aal = level && session && level.token === session.access_token ? level.aal : null

  const signOut = async () => {
    await auth().signOut({ scope: 'local' })
  }

  if (session === undefined) return <Card eyebrow={eyebrow} title="Admin"><p className="text-sm text-ink-3">Loading…</p></Card>
  if (session === null) return <Card eyebrow={eyebrow} title="Admin sign-in"><SignIn /></Card>

  const roles: string[] = session.user.app_metadata?.roles ?? []
  const god = roles.includes('god')
  if (!god && !(role && roles.includes(role))) {
    return (
      <Card eyebrow={eyebrow} title="No access">
        <p className="text-sm text-ink-2">{session.user.email} has no access here.</p>
        <Button variant="secondary" onClick={signOut}>Sign out</Button>
      </Card>
    )
  }
  if (god && aal !== 'aal2') {
    if (aal === null) return <Card eyebrow={eyebrow} title="Admin"><p className="text-sm text-ink-3">Loading…</p></Card>
    return (
      <Card eyebrow={eyebrow} title="Two-step login">
        <TwoStep />
        <Button variant="ghost" size="sm" onClick={signOut}>Sign out</Button>
      </Card>
    )
  }
  return <>{children({ email: session.user.email ?? '', signOut })}</>
}
