'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { BonusQuestion } from '@/lib/tips/types'
import { bonusFact, RUNNING_COUNT } from '@/lib/tips/bonusFacts'
import { bonusText } from '@/lib/tournaments'
import { call, type AdminTabProps } from './api'
import { useAction } from './useAction'

function Question({ q, slug, data, reload }: { q: BonusQuestion } & AdminTabProps) {
  const [value, setValue] = useState(q.correct_number === null ? '' : String(q.correct_number))
  const [chosen, setChosen] = useState<string[]>(q.correct_choices ?? (q.correct_teams ?? []).map(String))
  const { busy, run, note } = useAction()
  const { text, choices } = bonusText(slug, q.question_key)

  const put = (body: unknown) =>
    run(async () => {
      await call(`${slug}/bonus/${q.question_key}`, 'PUT', body)
      await reload()
    })
  const answer = () => {
    if (q.answer_type === 'number') return { correct_number: value.trim() === '' ? null : Number(value.replace(',', '.')) }
    if (q.answer_type === 'team') return { correct_teams: chosen.length ? chosen.map(Number) : null }
    return { correct_choices: chosen.length ? chosen : null }
  }
  const options =
    q.answer_type === 'team'
      ? [...data.teams].sort((a, b) => a.name.localeCompare(b.name)).map(t => ({ value: String(t.team_id), label: t.name }))
      : (choices ?? []).map(c => ({ value: c.value, label: c.label }))

  return (
    <li className="flex flex-col gap-3 border-t border-line p-5 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className={q.active ? 'font-medium' : 'font-medium text-ink-3 line-through'}>{text}</span>
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => put({ active: !q.active })}>{q.active ? 'Drop this question' : 'Use this question'}</Button>
      </div>
      {q.question_key === RUNNING_COUNT && (
        <p className="max-w-[640px] text-[13px] text-ink-3">
          The results sync keeps this at the top scorer’s goals so far, from the scorers it reads with each result (not for results entered by hand). It scores only once the final has been played. A value saved here is replaced on the sync’s next run.
        </p>
      )}
      {q.answer_type === 'number' ? (
        <Input aria-label={text} inputMode="decimal" className="max-w-32" value={value} onChange={e => setValue(e.target.value)} />
      ) : (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2 text-[13px] text-ink-3">Choose several if they tie.</legend>
          {options.map(o => {
            const on = chosen.includes(o.value)
            return (
              <button
                key={o.value} type="button" aria-pressed={on}
                onClick={() => setChosen(c => (c.includes(o.value) ? c.filter(x => x !== o.value) : [...c, o.value]))}
                className={`h-8 cursor-pointer rounded-full border px-3 text-[13px] ${on ? 'border-accent bg-accent-soft text-ink' : 'border-line-strong text-ink-2'}`}
              >
                {o.label}
              </button>
            )
          })}
        </fieldset>
      )}
      <div className="flex items-center gap-3">
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => put(answer())}>Save answer</Button>
        {note}
      </div>
    </li>
  )
}

interface Proposal {
  q: BonusQuestion
  body: Record<string, unknown>
  shown: string
  now: string
}

/** Settled answers from the results that differ from what is saved: unanswered questions, and answers a
 *  corrected result has changed. Nothing is saved until the admin confirms the list. */
function proposals({ slug, data }: AdminTabProps): Proposal[] {
  const teams = data.teams.map(x => ({ id: x.team_id, code: x.code, fifa_rank: x.fifa_rank }))
  const name = (id: number) => data.teams.find(x => x.team_id === id)?.name ?? String(id)
  const label = (q: BonusQuestion, c: string) => bonusText(slug, q.question_key).choices?.find(x => x.value === c)?.label ?? c
  return data.bonus.flatMap((q): Proposal[] => {
    const fact = q.active ? bonusFact(q.question_key, data.matches, teams) : null
    if (!fact?.settled || fact.kind !== q.answer_type) return []
    const saved = q.answer_type === 'number' ? (q.correct_number === null ? '' : String(q.correct_number))
      : q.answer_type === 'team' ? [...(q.correct_teams ?? [])].sort((a, b) => a - b).join(',') : (q.correct_choices ?? []).join(',')
    const wanted = fact.kind === 'team' ? fact.value.join(',') : String(fact.value)
    if (saved === wanted) return []
    const now = !saved ? 'empty' : q.answer_type === 'team' ? saved.split(',').map(id => name(Number(id))).join(', ')
      : q.answer_type === 'choice' ? saved.split(',').map(c => label(q, c)).join(', ') : saved
    if (fact.kind === 'number') return [{ q, body: { correct_number: fact.value }, shown: String(fact.value), now }]
    if (fact.kind === 'team') return [{ q, body: { correct_teams: fact.value }, shown: fact.value.map(name).join(', '), now }]
    return [{ q, body: { correct_choices: [fact.value] }, shown: label(q, fact.value), now }]
  })
}

function FromResults(props: AdminTabProps) {
  const [open, setOpen] = useState<Proposal[] | null>(null)
  const { busy, run, note } = useAction()
  const save = () =>
    run(async () => {
      for (const p of open!) await call(`${props.slug}/bonus/${p.q.question_key}`, 'PUT', p.body)
      setOpen(null)
      await props.reload()
    }, 'Saved from the results')
  return (
    <div className="mb-6 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setOpen(proposals(props))}>Fill in from results</Button>
        {note}
      </div>
      <p className="max-w-[640px] text-[13px] text-ink-3">
        Takes every answer the results have settled, for questions that can be worked out from them. The top scorer’s goals is kept up to date by the results sync instead. Press it again after correcting a result.
      </p>
      {open && (open.length === 0 ? (
        <p role="status" className="text-sm text-ink-2">Nothing to fill in: no settled answer differs from what is saved.</p>
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
          <ul className="flex flex-col gap-1.5 text-sm">
            {open.map(p => (
              <li key={p.q.question_key}>
                {bonusText(props.slug, p.q.question_key).text} <span className="font-mono">{p.shown}</span>
                <span className="text-ink-3"> (now {p.now})</span>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={save}>Save {open.length === 1 ? 'this answer' : `these ${open.length} answers`}</Button>
            <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>Cancel</Button>
          </div>
        </div>
      ))}
    </div>
  )
}

export function BonusTab(props: AdminTabProps) {
  return (
    <>
      {!props.data.locked && <p className="mb-4 text-sm text-ink-3">Predictions are still open. Answers can be entered once they lock; questions can be dropped already.</p>}
      {props.data.locked && <FromResults {...props} />}
      <ul className="rounded-2xl border border-line bg-surface">
        {props.data.bonus.map(q => <Question key={q.question_key} q={q} {...props} />)}
      </ul>
    </>
  )
}
