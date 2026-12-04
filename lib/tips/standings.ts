import type { BonusQuestion, Match, Stage, StageConfig } from './types'

/** Picks a complete entry has: every group match, every stage slot, every active bonus question. */
export const picksNeeded = (matches: Match[], stages: StageConfig[], questions: BonusQuestion[]) =>
  matches.filter(m => m.stage === 'group').length + stages.reduce((sum, s) => sum + s.slots, 0) + questions.filter(q => q.active).length

export interface StandingsRow {
  teamId: number
  played: number
  won: number
  drawn: number
  lost: number
  scored: number
  conceded: number
  points: number
}

/** shortcut: points, goal difference, goals scored. FIFA's further tie-breaks are left out because the
 *  admin or the sync sets the real knockout fixtures, so the order here cannot affect scoring. */
export function groupStandings(teamIds: number[], matches: Match[]): StandingsRow[] {
  const table = new Map<number, StandingsRow>(
    teamIds.map(teamId => [teamId, { teamId, played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0, points: 0 }])
  )
  for (const m of matches) {
    if (m.stage !== 'group' || m.home_score === null || m.away_score === null) continue
    for (const [id, scored, conceded] of [
      [m.home_team_id, m.home_score, m.away_score],
      [m.away_team_id, m.away_score, m.home_score],
    ] as [number, number, number][]) {
      const row = table.get(id)
      if (!row) continue
      row.played++
      row.scored += scored
      row.conceded += conceded
      if (scored > conceded) row.won++
      else if (scored === conceded) row.drawn++
      else row.lost++
      row.points = row.won * 3 + row.drawn
    }
  }
  const difference = (r: StandingsRow) => r.scored - r.conceded
  return [...table.values()].sort((a, b) => b.points - a.points || difference(b) - difference(a) || b.scored - a.scored)
}

export type Warning =
  | { kind: 'missing'; teamId: number; stage: Stage; previous: Stage }
  | { kind: 'bronze'; teamId: number }

/** Decision F: free picks. These only produce a warning. `order` is the tournament's stages in order. */
export function inconsistencies(order: Stage[], picks: Partial<Record<Stage, number[]>>): Warning[] {
  const rounds = order.filter(s => s !== 'bronze' && s !== 'champion')
  const warnings: Warning[] = []
  const check = (stage: Stage, previous: Stage | undefined) => {
    // An empty earlier round has not been filled in yet, so there is nothing to compare with.
    if (!previous || !picks[previous]?.length) return
    for (const teamId of picks[stage] ?? [])
      if (!picks[previous].includes(teamId)) warnings.push({ kind: 'missing', teamId, stage, previous })
  }
  rounds.forEach((stage, i) => check(stage, rounds[i - 1]))
  check('champion', rounds.at(-1))
  check('bronze', rounds.at(-2))
  for (const teamId of picks.bronze ?? []) if (picks.final?.includes(teamId)) warnings.push({ kind: 'bronze', teamId })
  return warnings
}
