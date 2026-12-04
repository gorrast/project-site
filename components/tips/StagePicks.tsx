'use client'

import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import type { Split } from '@/lib/tips/queries'
import { useT, type TextKey } from '@/lib/tips/text'
import { bracketPlan, type Slot } from '@/lib/tips/bracket'
import { inconsistencies, predictedPoints } from '@/lib/tips/standings'
import type { Picks, Points, Stage, StageConfig, Team } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
import { useSourceLabel } from './Bracket'
import { PointsMark } from './PointsMark'
import { useTournament } from './TournamentShell'
import { Notice } from './ui'

export interface StageChange {
  stage: Stage
  add?: number
  remove?: number
}

/** Teams known to have reached each stage, and whether the stage is fully decided. Mirrors tips.v_team_stage. */
function useReached() {
  const { matches } = useTournament()
  const reached: Partial<Record<Stage, Set<number>>> = {}
  const add = (stage: Stage, id: number | null) => id !== null && (reached[stage] ??= new Set()).add(id)
  for (const m of matches) {
    if (m.stage === 'group') continue
    if (m.stage !== 'bronze') {
      add(m.stage, m.home_team_id)
      add(m.stage, m.away_team_id)
    }
    if ((m.stage === 'final' || m.stage === 'bronze') && m.home_score !== null && m.away_score !== null) {
      const diff = m.home_score - m.away_score || (m.home_pens ?? 0) - (m.away_pens ?? 0)
      if (diff) add(m.stage === 'final' ? 'champion' : 'bronze', diff > 0 ? m.home_team_id : m.away_team_id)
    }
  }
  return reached
}

/** A searchable team field. Saves when a suggestion is chosen, on Enter or when the field loses focus;
 *  emptying it removes the pick, and text that names no team is put back. */
function TeamField({ label, placeholder, value, options, onCommit }: {
  label: string
  placeholder: string
  value: Team | undefined
  /** in the order they are suggested */
  options: Team[]
  onCommit: (teamId: number | undefined) => void
}) {
  const listId = useId()
  const stored = value?.name ?? ''
  const [text, setText] = useState(stored)
  const commit = (raw: string) => {
    const wanted = raw.trim().toLowerCase()
    if (!wanted) return value && onCommit(undefined)
    const hit = options.find(o => o.name.toLowerCase() === wanted)
    if (!hit) return setText(stored)
    setText(hit.name)
    if (hit.id !== value?.id) onCommit(hit.id)
  }
  return (
    <>
      <Input
        aria-label={label}
        list={listId}
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        onFocus={e => e.currentTarget.select()}
        onChange={e => {
          setText(e.target.value)
          // Picking a suggestion (not typing) saves straight away.
          const typed = (e.nativeEvent as InputEvent).inputType
          if (!typed || typed === 'insertReplacementText') commit(e.target.value)
        }}
        onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={e => commit(e.target.value)}
      />
      <datalist id={listId}>
        {options.map(o => <option key={o.id} value={o.name} />)}
      </datalist>
    </>
  )
}

export function StagePicks({ picks, points, split, onChange }: {
  picks: Picks
  points?: Points
  split?: Split
  onChange?: (change: StageChange) => void
}) {
  const { t, points: format, percent } = useT()
  const { tournament, stages, teams, teamById, matches } = useTournament()
  // Mirrors tips.check_stage_pick: the first knockout stage takes at most this many teams per group.
  const perGroup = tournament.advance_per_group + (tournament.best_thirds > 0 ? 1 : 0)
  const reached = useReached()
  const order = stages.map(s => s.stage)
  const name = (id: number) => { const team = teamById.get(id); return team ? team.name : '?' }
  const warnings = inconsistencies(order, picks.stages)

  /** The round a stage's teams come from: the final's for the champion, the semi-finals' for third place. */
  const feeder = (stage: Stage, index: number): Stage | undefined =>
    stage === 'champion' ? 'final' : stage === 'bronze' ? 'sf' : order[index - 1]

  /** A first-round button. `place` and `pts` come from the player's own group picks, when there are any. */
  const chip = (stage: StageConfig, team: Team, place?: { rank: number; pts: number }) => {
    const chosen = picks.stages[stage.stage] ?? []
    const on = chosen.includes(team.id)
    const groupFull = chosen.filter(id => teamById.get(id)?.group_letter === team.group_letter).length >= perGroup
    const full = chosen.length >= stage.slots || groupFull
    return (
      <button
        key={team.id}
        type="button"
        aria-pressed={on}
        disabled={!on && full}
        onClick={() => onChange?.({ stage: stage.stage, ...(on ? { remove: team.id } : { add: team.id }) })}
        className={cn(
          'flex w-full min-w-0 cursor-pointer gap-1.5 border px-3 text-left text-[13px] whitespace-nowrap disabled:cursor-default disabled:border-line disabled:text-ink-3',
          // With a place and points the button takes two lines, so the name keeps its room on a phone.
          place ? 'items-start rounded-xl py-1.5' : 'h-8 items-center justify-center rounded-full',
          on ? 'border-accent bg-accent-soft text-ink' : 'border-line-strong text-ink-2'
        )}
      >
        {place && <span className="w-3 shrink-0 pt-px font-mono text-[11px] text-ink-3" title={t('groupRank')}>{place.rank}</span>}
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate">{team.name}</span>
            {team.fifa_rank && <span className="font-mono text-[11px] text-ink-3">({team.fifa_rank})</span>}
          </span>
          {place && <span className="font-mono text-[11px] text-ink-3 tabular-nums">{t(place.pts === 1 ? 'groupPoint' : 'groupPoints', { n: place.pts })}</span>}
        </span>
      </button>
    )
  }

  const predicted = predictedPoints(matches, picks.matches)
  /** A group's teams by the points the player's 1X2 picks give them (ties share a place), then by FIFA
   *  ranking. Places and points only once the player has picked a match in the group. */
  const groupTeams = (letter: string) => {
    const pts = (x: Team) => predicted.get(x.id) ?? 0
    const members = teams.filter(x => x.group_letter === letter)
    const picked = matches.some(m => m.stage === 'group' && m.group_letter === letter && picks.matches[m.id])
    return [...members]
      .sort((a, b) => pts(b) - pts(a) || (a.fifa_rank ?? 999) - (b.fifa_rank ?? 999) || a.name.localeCompare(b.name))
      .map(team => ({ team, place: picked ? { rank: 1 + members.filter(x => pts(x) > pts(team)).length, pts: pts(team) } : undefined }))
  }

  // Where each later pick sits in the bracket the player's own picks make. Guidance only.
  const plan = onChange ? bracketPlan(tournament, stages, teams, matches, picks, predicted) : null
  const source = useSourceLabel()
  const sideName = (slot: Slot, i: 0 | 1) => {
    const id = slot.sides[i]
    return id === null ? source(i === 0 ? slot.feeder.home_source : slot.feeder.away_source) : name(id)
  }

  const editor = (stage: StageConfig, index: number) => {
    const chosen = picks.stages[stage.stage] ?? []
    if (index === 0) {
      const letters = [...new Set(teams.map(x => x.group_letter))].sort()
      return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
          {letters.map(letter => (
            <div key={letter} role="group" aria-label={t('group', { letter })} className="flex flex-col gap-2">
              <span className="font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase">
                {t('group', { letter })} · {chosen.filter(id => teamById.get(id)?.group_letter === letter).length}/{perGroup}
              </span>
              {/* Two equal columns, as wide as the longest name needs; the predicted top two on the first row. */}
              <div className="inline-grid max-w-full grid-cols-2 gap-2 self-start">
                {groupTeams(letter).map(({ team, place }) => chip(stage, team, place))}
              </div>
            </div>
          ))}
        </div>
      )
    }
    const from = feeder(stage.stage, index)
    const previous = from ? picks.stages[from] ?? [] : []
    const byName = (a: Team, b: Team) => a.name.localeCompare(b.name)
    // Teams picked for the round before come first in the suggestions.
    const suggested = [...teams.filter(x => previous.includes(x.id)).sort(byName), ...teams.filter(x => !previous.includes(x.id)).sort(byName)]
    const title = t(`title_${stage.stage}` as TextKey)
    const slots = plan?.slots[stage.stage]
    if (slots) {
      return (
        <ol className="flex max-w-96 flex-col gap-3">
          {slots.map((slot, i) => {
            const current = slot.team
            const from = t('slotFrom', { a: sideName(slot, 0), b: sideName(slot, 1) })
            // The two teams of the match this field's team comes from are suggested first.
            const own = slot.sides.filter((id): id is number => id !== null)
            const options = [...suggested.filter(x => own.includes(x.id)), ...suggested.filter(x => !own.includes(x.id))]
            return (
              // Keyed by the whole round: a saved pick can land in another field, and the one typed in must clear.
              <li key={`${slot.key}:${current ?? ''}:${chosen.join(',')}`} className="flex items-start gap-3">
                <span className="w-5 pt-7 text-right font-mono text-[13px] text-ink-3 tabular-nums">{i + 1}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="truncate text-xs text-ink-3">{from}</span>
                  <TeamField
                    label={`${title}: ${from}`}
                    placeholder={t('searchTeam')}
                    value={current === undefined ? undefined : teamById.get(current)}
                    options={options.filter(x => x.id === current || !chosen.includes(x.id))}
                    onCommit={id => onChange?.({ stage: stage.stage, remove: current, add: id })}
                  />
                </div>
              </li>
            )
          })}
        </ol>
      )
    }
    return (
      <ol className="flex max-w-80 flex-col gap-2">
        {Array.from({ length: stage.slots }, (_, slot) => {
          const current = chosen[slot]
          return (
            <li key={`${slot}:${current ?? ''}`} className="flex items-center gap-3">
              <span className="w-5 text-right font-mono text-[13px] text-ink-3 tabular-nums">{slot + 1}</span>
              <TeamField
                label={stage.slots === 1 ? title : t('slot', { stage: title, n: slot + 1 })}
                placeholder={t('searchTeam')}
                value={current === undefined ? undefined : teamById.get(current)}
                options={suggested.filter(x => x.id === current || !chosen.includes(x.id))}
                onCommit={id => onChange?.({ stage: stage.stage, remove: current, add: id })}
              />
            </li>
          )
        })}
      </ol>
    )
  }

  const counts = (stage: Stage) => split?.stages[stage] ?? {}
  const share = (stage: Stage, id: number) => percent(Math.round(((counts(stage)[id] ?? 0) / (split?.players || 1)) * 100) / 100)

  /** Top three for the one- and two-team stages; with more slots the top is everyone's sure things. */
  const popular = (stage: StageConfig) => {
    if (!split || stage.slots > 2) return null
    const top = Object.entries(counts(stage.stage)).sort((a, b) => b[1] - a[1]).slice(0, 3)
    if (top.length === 0) return null
    const list = top.map(([id]) => `${name(Number(id))} ${share(stage.stage, Number(id))}`).join(', ')
    return <p className="mt-3 text-[13px] text-ink-3">{t('mostPicked', { list })}</p>
  }

  const result = (stage: StageConfig) => {
    const chosen = picks.stages[stage.stage] ?? []
    const known = reached[stage.stage] ?? new Set()
    if (chosen.length === 0) return <><p className="text-sm text-ink-3">–</p>{popular(stage)}</>
    return (
      <>
      <ul className="flex flex-wrap gap-2">
        {chosen.map(id => {
          const hit = known.has(id)
          const miss = !hit && known.size >= stage.slots
          return (
            <li key={id} className={cn('flex h-8 items-center gap-2 rounded-full border px-3 text-[13px]', hit ? 'border-accent bg-accent-soft text-ink' : miss ? 'border-line text-ink-3 line-through' : 'border-line-strong text-ink-2')}>
              {name(id)}
              {split && <span className="font-mono text-[11px] text-ink-3">{share(stage.stage, id)}</span>}
              {hit && <span className="font-mono text-xs">{format(points?.stages[stage.stage]?.[id] ?? 0)}</span>}
            </li>
          )
        })}
      </ul>
      {popular(stage)}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {plan && <p className="max-w-[640px] text-[13px] text-ink-3">{t('bracketHint')}</p>}
      {onChange && (warnings.length > 0 || (plan?.meetings.length ?? 0) > 0) && (
        <Notice kind="info">
          <p className="mb-1 font-medium">{t('warnTitle')}</p>
          <ul className="list-disc pl-5">
            {warnings.map((w, i) => (
              <li key={i}>
                {w.kind === 'bronze'
                  ? t('warnBronze', { team: name(w.teamId) })
                  : t('warnNotIn', { team: name(w.teamId), stage: t(w.stage), previous: t(w.previous) })}
              </li>
            ))}
            {plan?.meetings.map(m => (
              <li key={`${m.stage}:${m.feeder.match_no}`}>
                {t('warnMeet', { a: name(m.teams[0]), b: name(m.teams[1]), round: t(m.feeder.stage as TextKey), stage: t(m.stage) })}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {stages.map((stage, index) => {
        const chosen = picks.stages[stage.stage] ?? []
        const scored = points && Object.values(points.stages[stage.stage] ?? {}).reduce((a, b) => a + b, 0)
        return (
          <section key={stage.stage} className="rounded-2xl border border-line bg-surface p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-lg font-semibold tracking-[-0.01em]">{t(`title_${stage.stage}` as TextKey)}</h3>
              {onChange ? (
                <span className={cn('font-mono text-[13px] tabular-nums', chosen.length === stage.slots ? 'text-ink' : 'text-ink-3')}>
                  {chosen.length}/{stage.slots}
                </span>
              ) : (
                <PointsMark value={reached[stage.stage] ? scored : undefined} />
              )}
            </div>
            {onChange ? editor(stage, index) : result(stage)}
          </section>
        )
      })}
      {points && points.medal > 0 && (
        <div className="flex items-center justify-between rounded-2xl border border-line bg-surface p-5">
          <span className="text-lg font-semibold tracking-[-0.01em]">{t('medalBonus')}</span>
          <PointsMark value={points.medal} />
        </div>
      )}
    </div>
  )
}
