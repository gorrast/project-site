'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { useT } from '@/lib/tips/text'
import type { BonusAnswer, BonusQuestion, Picks, Points } from '@/lib/tips/types'
import { bonusFact, isProvisional } from '@/lib/tips/bonusFacts'
import { bonusText } from '@/lib/tournaments'
import { PointsMark } from './PointsMark'
import { useTournament } from './TournamentShell'

const EMPTY: BonusAnswer = { answer_number: null, answer_team_id: null, answer_choice: null }

/** Saves when the field loses focus. Anything that is not a whole number from 0 to 1000 is put back. */
function NumberAnswer({ id, value, onCommit }: { id: string; value: number | null; onCommit: (value: number | null) => void }) {
  const stored = value === null ? '' : String(value)
  const [text, setText] = useState(stored)
  return (
    <Input
      id={id}
      inputMode="numeric"
      className="max-w-32"
      value={text}
      onChange={e => setText(e.target.value)}
      onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
      onBlur={() => {
        const trimmed = text.trim()
        const valid = trimmed === '' || (/^\d{1,4}$/.test(trimmed) && Number(trimmed) <= 1000)
        if (!valid) return setText(stored)
        setText(trimmed)
        if (trimmed !== stored) onCommit(trimmed === '' ? null : Number(trimmed))
      }}
    />
  )
}

/** Answers as text: the correct one (`show`) and a player's (`given`). null when there is none. */
export function useAnswerText() {
  const { tournament, teamById } = useTournament()
  const name = (id: number) => { const team = teamById.get(id); return team ? team.name : '?' }
  const show = (q: BonusQuestion, value: { n: number | null; teams: number[] | null; choices: string[] | null }) => {
    if (q.answer_type === 'number') return value.n === null ? null : String(value.n)
    if (q.answer_type === 'team') return value.teams?.map(name).join(', ') || null
    const { choices } = bonusText(tournament.slug, q.question_key)
    return value.choices?.map(c => { const found = choices?.find(x => x.value === c); return found ? found.label : c }).join(', ') || null
  }
  const given = (q: BonusQuestion, answer: BonusAnswer | undefined) =>
    answer
      ? show(q, {
          n: answer.answer_number,
          teams: answer.answer_team_id === null ? null : [answer.answer_team_id],
          choices: answer.answer_choice === null ? null : [answer.answer_choice],
        })
      : null
  return { show, given }
}

export function BonusPicks({ picks, points, onAnswer }: {
  picks: Picks
  points?: Points
  /** null clears the answer */
  onAnswer?: (key: string, answer: BonusAnswer | null) => void
}) {
  const { t } = useT()
  const { tournament, questions, teams, matches } = useTournament()
  const { show, given: givenText } = useAnswerText()

  /** The answer the results give so far, while no correct answer has been entered. */
  const soFar = (q: BonusQuestion) => {
    if (isProvisional(q.question_key, matches)) return q.correct_number === null ? null : t('bonusSoFar', { answer: String(q.correct_number) })
    const fact = bonusFact(q.question_key, matches, teams)
    if (!fact || fact.kind !== q.answer_type) return null
    const answer = show(q, {
      n: fact.kind === 'number' ? fact.value : null,
      teams: fact.kind === 'team' ? fact.value : null,
      choices: fact.kind === 'choice' ? [fact.value] : null,
    })
    return answer && t(fact.settled ? 'bonusSettled' : 'bonusSoFar', { answer })
  }

  const editor = (q: BonusQuestion, id: string) => {
    const answer = picks.bonus[q.question_key]
    if (q.answer_type === 'number') {
      return (
        <NumberAnswer
          // Remounts when the stored value changes under it (a failed save reloads the picks).
          key={answer?.answer_number ?? ''}
          id={id}
          value={answer?.answer_number ?? null}
          onCommit={n => onAnswer?.(q.question_key, n === null ? null : { ...EMPTY, answer_number: n })}
        />
      )
    }
    const isTeam = q.answer_type === 'team'
    const options = isTeam
      ? [...teams].sort((a, b) => a.name.localeCompare(b.name)).map(x => ({ value: String(x.id), label: x.name }))
      : (bonusText(tournament.slug, q.question_key).choices ?? []).map(c => ({ value: c.value, label: c.label }))
    const value = isTeam ? answer?.answer_team_id : answer?.answer_choice
    return (
      <NativeSelect
        id={id}
        className="max-w-72"
        value={value ?? ''}
        onChange={e => {
          const v = e.target.value
          onAnswer?.(q.question_key, !v ? null : isTeam ? { ...EMPTY, answer_team_id: Number(v) } : { ...EMPTY, answer_choice: v })
        }}
      >
        <option value="">{t('choose')}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </NativeSelect>
    )
  }

  return (
    <div className="rounded-2xl border border-line bg-surface">
      {questions.filter(q => q.active || !onAnswer).map((q, i) => {
        const { text, hint } = bonusText(tournament.slug, q.question_key)
        const id = `bonus-${q.question_key}`
        const answer = picks.bonus[q.question_key]
        // A running count is shown as "so far" and scores nothing yet.
        const correct = isProvisional(q.question_key, matches) ? null : show(q, { n: q.correct_number, teams: q.correct_teams, choices: q.correct_choices })
        const given = givenText(q, answer)
        return (
          <div key={q.question_key} className={`flex flex-col gap-2 p-5 ${i ? 'border-t border-line' : ''}`}>
            <label htmlFor={onAnswer ? id : undefined} className="text-[15px] font-medium">{text}</label>
            {hint && <p className="max-w-[640px] text-[13px] text-ink-3">{hint}</p>}
            {onAnswer ? editor(q, id) : (
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
                <span className="font-mono text-sm">{given ?? '–'}</span>
                <span className="flex items-center gap-4 text-[13px] text-ink-3">
                  {!q.active ? t('notScored') : correct ? t('correctAnswer', { answer: correct }) : soFar(q)}
                  {q.active && <PointsMark value={correct ? points?.bonus[q.question_key] ?? 0 : undefined} />}
                </span>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
