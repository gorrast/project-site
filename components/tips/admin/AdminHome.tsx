'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AdminGate, type AdminAccount } from '@/components/AdminGate'
import { SectionHeading } from '@/components/SectionHeading'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { call } from './api'
import { useAction } from './useAction'

interface Account {
  id: string
  email: string | null
  first_name: string | null
  last_name: string | null
  created_at: string
  last_sign_in_at: string | null
  banned: boolean
  roles: string[]
  tournaments: number
}

interface TournamentRow {
  slug: string
  name: string
  status: string
  prediction_deadline: string
}

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const when = (iso: string | null) => (iso ? day.format(new Date(iso)) : '–')

/** English only, like the other admin panels. */
export function AdminHome() {
  return <AdminGate eyebrow="Tips" role="tips_admin">{account => <Overview account={account} />}</AdminGate>
}

function Overview({ account }: { account: AdminAccount }) {
  const [users, setUsers] = useState<Account[] | null>(null)
  const [tournaments, setTournaments] = useState<TournamentRow[] | null>(null)
  const [signupsOpen, setSignupsOpen] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(
    () =>
      Promise.all([
        call<{ users: Account[] }>('users'),
        call<{ tournaments: TournamentRow[] }>('tournaments'),
        call<{ signups_open: boolean }>('settings'),
      ]).then(([u, t, s]) => {
        setUsers(u.users)
        setTournaments(t.tournaments)
        setSignupsOpen(s.signups_open)
      }),
    []
  )
  useEffect(() => {
    load().catch((e: Error) => setError(e.message))
  }, [load])

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 pt-[clamp(24px,5vw,48px)] pb-10">
        <div>
          <div className="mb-1.5 font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">Tips · admin</div>
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">Overview</h1>
        </div>
        <Button variant="ghost" size="sm" onClick={account.signOut}>Sign out</Button>
      </div>
      {error && <p role="alert" className="text-sm text-neg">{error}</p>}
      {!users || !tournaments || signupsOpen === null ? (
        !error && <p className="text-sm text-ink-3">Loading…</p>
      ) : (
        <div className="flex flex-col gap-16">
          <section>
            <SectionHeading title="Tournaments" />
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4">
              {tournaments.map(x => (
                <li key={x.slug}>
                  <Link href={`/tips/admin/${x.slug}`} className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-accent hover:bg-surface-2">
                    <span className="font-display text-xl font-semibold tracking-[-0.02em]">{x.name}</span>
                    <span className="text-[13px] text-ink-3">{x.status} · deadline {when(x.prediction_deadline)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <SignUp open={signupsOpen} reload={load} />
          <Users users={users} reload={load} />
        </div>
      )}
    </>
  )
}

function SignUp({ open, reload }: { open: boolean; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction()
  const toggle = () =>
    run(async () => {
      await call('settings', 'PUT', { signups_open: !open })
      await reload()
    }, open ? 'Sign-up closed' : 'Sign-up opened')
  return (
    <section>
      <SectionHeading title="Sign-up" caption="Closing it stops new accounts from the sign-in page. Existing accounts still sign in, and accounts made in the Supabase dashboard still work." />
      <div className="flex flex-wrap items-center gap-4">
        <span className="text-sm">{open ? 'Open: anyone can create an account.' : 'Closed: nobody can create an account.'}</span>
        <Button variant="secondary" size="sm" disabled={busy} onClick={toggle}>{open ? 'Close sign-up' : 'Open sign-up'}</Button>
        {note}
      </div>
    </section>
  )
}

function Users({ users, reload }: { users: Account[]; reload: () => Promise<void> }) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const { busy, run, note } = useAction()
  const act = (path: string, method: string, body: unknown, done: string) =>
    run(async () => {
      await call(path, method, body)
      setConfirming(null)
      await reload()
    }, done)

  return (
    <section>
      <SectionHeading title="Accounts" caption="Every account in this Supabase project, newest first. Accounts with a role are changed with SQL." />
      <div className="mb-4 flex min-h-5 items-center gap-4 text-sm text-ink-3">{users.length} accounts {note}</div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <Table className="min-w-[760px]">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Signed up</TableHead>
              <TableHead>Last sign-in</TableHead>
              <TableHead className="text-right">Tournaments</TableHead>
              <TableHead className="pr-5 text-right" aria-label="Actions" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map(u => (
              <TableRow key={u.id}>
                <TableCell className="pl-5 font-medium">
                  {u.first_name ? `${u.first_name} ${u.last_name}` : <span className="text-ink-3">No tips profile</span>}
                  {u.banned && <span className="ml-2 rounded-full bg-[color-mix(in_srgb,var(--neg)_12%,transparent)] px-2 py-0.5 text-xs text-neg">Banned</span>}
                </TableCell>
                <TableCell className="text-ink-2">{u.email}</TableCell>
                <TableCell className="font-mono text-[13px] text-ink-3 tabular-nums">{when(u.created_at)}</TableCell>
                <TableCell className="font-mono text-[13px] text-ink-3 tabular-nums">{when(u.last_sign_in_at)}</TableCell>
                <TableCell className="text-right font-mono text-[13px] tabular-nums">{u.tournaments}</TableCell>
                <TableCell className="pr-5 text-right whitespace-nowrap">
                  {u.roles.length > 0 ? (
                    <span className="font-mono text-xs text-ink-3">{u.roles.join(', ')}</span>
                  ) : confirming === u.id ? (
                    <span className="inline-flex items-center gap-2">
                      <Button variant="secondary" size="xs" disabled={busy} onClick={() => act(`users/${u.id}`, 'DELETE', undefined, 'Deleted')}>Delete account and picks</Button>
                      <Button variant="ghost" size="xs" onClick={() => setConfirming(null)}>Cancel</Button>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Button variant="ghost" size="xs" disabled={busy} onClick={() => act(`users/${u.id}/ban`, 'PUT', { banned: !u.banned }, u.banned ? 'Unbanned' : 'Banned')}>
                        {u.banned ? 'Unban' : 'Ban'}
                      </Button>
                      <Button variant="ghost" size="xs" onClick={() => setConfirming(u.id)}>Delete</Button>
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="mt-4 text-[13px] text-ink-3">
        Ban stops sign-in and keeps the account’s picks and history. Delete removes the account with its profile, picks, posts and standings for good. Either takes up to an hour to reach a session that is already open.
      </p>
    </section>
  )
}
