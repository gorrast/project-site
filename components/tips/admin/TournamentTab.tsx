'use client'

import { useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { CARD, Field } from '../ui'
import { call, type AdminData, type AdminTabProps } from './api'
import { useAction } from './useAction'

/** <input type="datetime-local"> speaks local time without a zone. */
function toLocalInput(iso: string) {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function Settings({ slug, data, reload }: AdminTabProps) {
  const { tournament } = data
  const [deadline, setDeadline] = useState(toLocalInput(tournament.prediction_deadline))
  const [code, setCode] = useState(data.joinCode ?? '')
  const [status, setStatus] = useState(tournament.status)
  const { busy, run, note } = useAction()

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const body: Record<string, string> = {}
      if (deadline !== toLocalInput(tournament.prediction_deadline)) body.prediction_deadline = new Date(deadline).toISOString()
      if (code !== data.joinCode) body.join_code = code
      if (status !== tournament.status) body.status = status
      await call(slug, 'PATCH', body)
      await reload()
    })
  }

  const archived = tournament.status === 'archived'
  return (
    <form onSubmit={save} className={`${CARD} flex flex-col gap-4`}>
      <h2 className="text-lg font-semibold tracking-[-0.01em]">Settings</h2>
      <Field
        label="Deadline (your local time)" type="datetime-local" value={deadline} onChange={e => setDeadline(e.target.value)}
        disabled={data.locked} hint={data.locked ? 'It has passed and everyone’s picks are public, so it cannot move.' : 'At the latest the first kickoff.'} required
      />
      <Field label="Join code" value={code} onChange={e => setCode(e.target.value)} disabled={archived} hint="At least 6 characters, no spaces." minLength={6} maxLength={40} pattern="\S+" required />
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-ink-2">Status</span>
        <NativeSelect value={status} disabled={archived} onChange={e => setStatus(e.target.value as typeof status)}>
          <option value="draft">Draft (hidden from players)</option>
          <option value="active">Active</option>
          {archived && <option value="archived">Archived</option>}
        </NativeSelect>
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || archived}>Save settings</Button>
        {note}
      </div>
    </form>
  )
}

function TeamRow({ team, slug, locked, reload }: { team: AdminData['teams'][number]; slug: string; locked: boolean; reload: () => Promise<void> }) {
  const [form, setForm] = useState({ code: team.code, name_sv: team.name_sv, name_en: team.name_en, fifa_rank: String(team.fifa_rank ?? '') })
  const { busy, run, note } = useAction()
  const set = (patch: Partial<typeof form>) => setForm(f => ({ ...f, ...patch }))
  const save = () =>
    run(async () => {
      const body: Record<string, unknown> = {}
      for (const key of ['code', 'name_sv', 'name_en'] as const) if (form[key] !== team[key]) body[key] = form[key].trim()
      if (form.fifa_rank !== String(team.fifa_rank ?? '')) body.fifa_rank = Number(form.fifa_rank)
      if (Object.keys(body).length === 0) return
      await call(`${slug}/teams/${team.team_id}`, 'PATCH', body)
      await reload()
    })
  return (
    <li className="flex flex-wrap items-center gap-2 border-t border-line py-2.5">
      <span className="w-6 font-mono text-[13px] text-ink-3">{team.group_letter}</span>
      <Input aria-label={`Code, ${team.code}`} className="w-20 font-mono uppercase" value={form.code} maxLength={4} onChange={e => set({ code: e.target.value.toUpperCase() })} />
      <Input aria-label={`Swedish name, ${team.code}`} className="w-44" value={form.name_sv} onChange={e => set({ name_sv: e.target.value })} />
      <Input aria-label={`English name, ${team.code}`} className="w-44" value={form.name_en} onChange={e => set({ name_en: e.target.value })} />
      <Input aria-label={`FIFA ranking, ${team.code}`} className="w-20 font-mono" inputMode="numeric" value={form.fifa_rank} disabled={locked} onChange={e => set({ fifa_rank: e.target.value })} />
      <Button variant="ghost" size="sm" disabled={busy} onClick={save}>Save</Button>
      {note}
    </li>
  )
}

function Finish({ slug, data, reload }: AdminTabProps) {
  const [asking, setAsking] = useState(false)
  const { busy, run, note } = useAction()
  const simulation = useAction()
  const archived = data.tournament.status === 'archived'
  const archive = () =>
    run(async () => {
      await call(`${slug}/archive`, 'POST')
      setAsking(false)
      await reload()
    }, 'Archived')
  return (
    <div className={`${CARD} flex flex-col items-start gap-4`}>
      <h2 className="text-lg font-semibold tracking-[-0.01em]">Operations</h2>
      <a className={buttonVariants({ variant: 'secondary' })} href={`/api/tips/${slug}/export.xlsx`}>Download Excel</a>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={simulation.busy || !data.locked || archived} onClick={() => simulation.run(() => call(`${slug}/simulate`, 'POST'), 'Started. New chances appear in a few minutes.')}>
          Recalculate win chances
        </Button>
        {simulation.note}
      </div>
      {!archived && (asking ? (
        <div className="flex flex-col gap-3">
          <p className="max-w-[480px] text-sm text-ink-2">Archiving freezes the tournament and records the final ranks. It cannot be undone here. It is refused if a result or a bonus answer is missing.</p>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={busy} onClick={archive}>Archive for good</Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </div>
      ) : <Button variant="ghost" onClick={() => setAsking(true)}>Archive…</Button>)}
      {note}
    </div>
  )
}

export function TournamentTab(props: AdminTabProps) {
  const { data, slug, reload } = props
  const { tournament } = data
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] items-start gap-4">
        <Settings key={`${tournament.prediction_deadline}${tournament.status}${data.joinCode}`} {...props} />
        <Finish {...props} />
      </div>
      <div className={CARD}>
        <h2 className="text-lg font-semibold tracking-[-0.01em]">Teams</h2>
        <p className="mb-4 max-w-[640px] text-[13px] text-ink-3">
          Rename a placeholder here once its team is known; every pick follows. If the team already exists from an earlier tournament, use “replaces” in the seed file instead. Rankings are fixed once predictions lock.
        </p>
        <ul>{data.teams.map(t => <TeamRow key={`${t.team_id}:${t.code}:${t.fifa_rank}`} team={t} slug={slug} locked={data.locked} reload={reload} />)}</ul>
      </div>
    </div>
  )
}
