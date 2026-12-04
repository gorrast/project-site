'use client'

import { NativeSelect } from '@/components/ui/native-select'
import type { Split } from '@/lib/tips/queries'
import { useT, type TextKey } from '@/lib/tips/text'
import { inconsistencies } from '@/lib/tips/standings'
import type { Picks, Points, Stage, StageConfig, Team } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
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

export function StagePicks({ picks, points, split, onChange }: {
  picks: Picks
  points?: Points
  split?: Split
  onChange?: (change: StageChange) => void
}) {
  const { t, points: format, percent } = useT()
  const { tournament, stages, teams, teamById } = useTournament()
  // Mirrors tips.check_stage_pick: the first knockout stage takes at most this many teams per group.
  const perGroup = tournament.advance_per_group + (tournament.best_thirds > 0 ? 1 : 0)
  const reached = useReached()
  const order = stages.map(s => s.stage)
  const name = (id: number) => { const team = teamById.get(id); return team ? team.name : '?' }
  const warnings = inconsistencies(order, picks.stages)

  const chip = (stage: StageConfig, team: Team, dim: boolean) => {
    const chosen = picks.stages[stage.stage] ?? []
    const on = chosen.includes(team.id)
    const groupFull = stage.stage === order[0] &&
      chosen.filter(id => teamById.get(id)?.group_letter === team.group_letter).length >= perGroup
    const full = chosen.length >= stage.slots || groupFull
    return (
      <button
        key={team.id}
        type="button"
        aria-pressed={on}
        disabled={!on && full}
        onClick={() => onChange?.({ stage: stage.stage, ...(on ? { remove: team.id } : { add: team.id }) })}
        className={cn(
          'h-8 cursor-pointer rounded-full border px-3 text-[13px] whitespace-nowrap disabled:cursor-default disabled:border-line disabled:text-ink-3',
          on ? 'border-accent bg-accent-soft text-ink' : dim ? 'border-line text-ink-3' : 'border-line-strong text-ink-2'
        )}
      >
        {team.name}
        {team.fifa_rank && <span className="ml-1.5 font-mono text-[11px] text-ink-3">{team.fifa_rank}</span>}
      </button>
    )
  }

  const editor = (stage: StageConfig, index: number) => {
    const chosen = picks.stages[stage.stage] ?? []
    if (stage.slots === 1) {
      return (
        <NativeSelect
          aria-label={t(`title_${stage.stage}` as TextKey)}
          value={chosen[0] ?? ''}
          onChange={e => onChange?.({ stage: stage.stage, remove: chosen[0], add: e.target.value ? Number(e.target.value) : undefined })}
        >
          <option value="">{t('choose')}</option>
          {[...teams].sort((a, b) => a.name.localeCompare(b.name)).map(team => (
            <option key={team.id} value={team.id}>{team.name}</option>
          ))}
        </NativeSelect>
      )
    }
    if (index === 0) {
      const letters = [...new Set(teams.map(x => x.group_letter))].sort()
      return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
          {letters.map(letter => (
            <div key={letter} role="group" aria-label={t('group', { letter })} className="flex flex-col gap-2">
              <span className="font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase">
                {t('group', { letter })} · {chosen.filter(id => teamById.get(id)?.group_letter === letter).length}/{perGroup}
              </span>
              <div className="flex flex-wrap gap-2">
                {teams.filter(x => x.group_letter === letter).map(team => chip(stage, team, false))}
              </div>
            </div>
          ))}
        </div>
      )
    }
    const previous = picks.stages[order[index - 1]] ?? []
    const sorted = [...teams].sort((a, b) => Number(previous.includes(b.id)) - Number(previous.includes(a.id)))
    return <div className="flex flex-wrap gap-2">{sorted.map(team => chip(stage, team, !previous.includes(team.id)))}</div>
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
      {onChange && warnings.length > 0 && (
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
