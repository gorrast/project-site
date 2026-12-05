'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import type { Match } from '@/lib/tips/types'
import { matchCodes } from '@/lib/tips/codes'
import { call, type AdminTabProps } from './api'
import { useAction } from './useAction'

const text = (n: number | null) => (n === null ? '' : String(n))
const number = (s: string) => (s.trim() === '' ? null : Number(s))
const when = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function MatchRow({ match, data, reload }: { match: Match } & Omit<AdminTabProps, 'slug'>) {
  const [form, setForm] = useState({
    home: text(match.home_score), away: text(match.away_score),
    homePens: text(match.home_pens), awayPens: text(match.away_pens),
    homeTeam: text(match.home_team_id), awayTeam: text(match.away_team_id),
    late: match.late_decided ?? false,
  })
  const { busy, run, note } = useAction()
  const set = (patch: Partial<typeof form>) => setForm(f => ({ ...f, ...patch }))
  const knockout = match.stage !== 'group'
  const teamName = (id: number | null, source: string | null) => data.teams.find(t => t.team_id === id)?.name ?? source ?? '?'

  const save = () =>
    run(async () => {
      const body: Record<string, unknown> = {}
      const scored = form.home.trim() !== '' || form.away.trim() !== '' || match.home_score !== null
      if (scored) {
        Object.assign(body, {
          home_score: number(form.home), away_score: number(form.away),
          home_pens: number(form.homePens), away_pens: number(form.awayPens), late_decided: form.late,
        })
      }
      if (knockout) {
        if (form.homeTeam !== text(match.home_team_id)) body.home_team_id = number(form.homeTeam)
        if (form.awayTeam !== text(match.away_team_id)) body.away_team_id = number(form.awayTeam)
      }
      await call(`matches/${match.id}`, 'PATCH', body)
      await reload()
    })

  const clear = () =>
    run(async () => {
      await call(`matches/${match.id}`, 'PATCH', {
        home_score: null, away_score: null, home_pens: null, away_pens: null, late_decided: null, result_locked: false,
      })
      setForm(f => ({ ...f, home: '', away: '', homePens: '', awayPens: '', late: false }))
      await reload()
    }, 'Cleared')

  const codes = matchCodes(data.matches)
  const code = codes.get(match.match_no) ?? String(match.match_no)
  // "W49" -> "Winner R1"; group places ("1A") stay as they are.
  const source = (s: string | null) => {
    const m = s?.match(/^([WL])(\d+)$/)
    return m ? `${m[1] === 'W' ? 'Winner' : 'Loser'} ${codes.get(Number(m[2])) ?? m[2]}` : s ?? '?'
  }

  const side = (which: 'home' | 'away') => {
    const label = which === 'home' ? 'Home' : 'Away'
    return (
      <div className="flex items-center gap-2">
        {knockout ? (
          <NativeSelect aria-label={`${label} team, ${code}`} className="w-48" value={form[`${which}Team`]} onChange={e => set({ [`${which}Team`]: e.target.value })}>
            <option value="">{source(match[`${which}_source`])}</option>
            {[...data.teams].sort((a, b) => a.name.localeCompare(b.name)).map(t => <option key={t.team_id} value={t.team_id}>{t.name}</option>)}
          </NativeSelect>
        ) : (
          <span className="w-48 truncate text-sm">{teamName(match[`${which}_team_id`], match[`${which}_source`])}</span>
        )}
        <Input aria-label={`${label} goals, ${code}`} inputMode="numeric" className="w-14 text-center font-mono" value={form[which]} onChange={e => set({ [which]: e.target.value })} />
        {knockout && form.home !== '' && form.home === form.away && (
          <Input aria-label={`${label} shootout goals, ${code}`} placeholder="pens" inputMode="numeric" className="w-16 text-center font-mono" value={form[`${which}Pens`]} onChange={e => set({ [`${which}Pens`]: e.target.value })} />
        )}
      </div>
    )
  }

  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line px-5 py-4 first:border-t-0">
      <div className="w-36">
        <div className="font-mono text-[13px]">{code}{match.group_letter ? ` · Group ${match.group_letter}` : ''}</div>
        <div className="text-xs text-ink-3">{when.format(new Date(match.kickoff))}</div>
        <div className="text-xs text-ink-3">{match.result_locked ? 'Entered by hand' : match.home_score !== null ? 'From the sync' : ''}</div>
      </div>
      <div className="flex flex-col gap-2">{side('home')}{side('away')}</div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="accent-(--accent)" checked={form.late} onChange={e => set({ late: e.target.checked })} />
        Decided after 85:00
        {match.home_score !== null && match.late_decided === null && <span className="text-warn">not set</span>}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" disabled={busy} onClick={save}>Save</Button>
        {match.home_score !== null && <Button variant="ghost" size="sm" disabled={busy} onClick={clear}>Clear</Button>}
        {note}
      </div>
    </li>
  )
}

export function ResultsTab({ data, reload }: AdminTabProps) {
  const [view, setView] = useState<'next' | 'all' | 'knockout'>('next')
  const unplayed = data.matches.filter(m => m.home_score === null)
  const shown =
    view === 'all' ? data.matches
    : view === 'knockout' ? data.matches.filter(m => m.stage !== 'group')
    : unplayed.slice(0, 12)
  const late = data.matches.filter(m => m.late_decided).length
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <Segmented
          label="Matches shown" size="sm" value={view} onChange={setView}
          options={[{ value: 'next', label: 'Next without a result' }, { value: 'knockout', label: 'Knockout' }, { value: 'all', label: 'All' }]}
        />
        <span className="text-[13px] text-ink-3">{data.matches.length - unplayed.length} of {data.matches.length} played, {late} decided after 85:00</span>
      </div>
      {!data.locked && <p className="mb-4 text-sm text-ink-3">Predictions are still open. Results can be entered once they lock; knockout teams can be set already.</p>}
      <ul className="rounded-2xl border border-line bg-surface">
        {shown.map(m => (
          // The key changes when the server's teams or result change, so the row never shows stale fields.
          <MatchRow key={`${m.id}:${m.home_team_id}:${m.away_team_id}:${m.home_score}:${m.away_score}`} match={m} data={data} reload={reload} />
        ))}
        {shown.length === 0 && <li className="p-5 text-sm text-ink-3">Every match has a result.</li>}
      </ul>
    </>
  )
}
