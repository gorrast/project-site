'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { BonusQuestion } from '@/lib/tips/types'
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
      ? [...data.teams].sort((a, b) => a.name_sv.localeCompare(b.name_sv, 'sv')).map(t => ({ value: String(t.team_id), label: t.name_sv }))
      : (choices ?? []).map(c => ({ value: c.value, label: c.label.sv }))

  return (
    <li className="flex flex-col gap-3 border-t border-line p-5 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className={q.active ? 'font-medium' : 'font-medium text-ink-3 line-through'}>{text.sv}</span>
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => put({ active: !q.active })}>{q.active ? 'Drop this question' : 'Use this question'}</Button>
      </div>
      {q.answer_type === 'number' ? (
        <Input aria-label={text.sv} inputMode="decimal" className="max-w-32" value={value} onChange={e => setValue(e.target.value)} />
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

export function BonusTab(props: AdminTabProps) {
  return (
    <>
      {!props.data.locked && <p className="mb-4 text-sm text-ink-3">Predictions are still open. Answers can be entered once they lock; questions can be dropped already.</p>}
      <ul className="rounded-2xl border border-line bg-surface">
        {props.data.bonus.map(q => <Question key={q.question_key} q={q} {...props} />)}
      </ul>
    </>
  )
}
