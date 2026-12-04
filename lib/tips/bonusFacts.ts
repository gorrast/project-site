import type { Match } from './types'

/** The top scorer's goals: the results sync keeps the running count in the answer, which only counts
 *  once the final is played. Same rule in tips.v_bonus_points and scripts/tips/model.py. */
export const RUNNING_COUNT = 'top_scorer_goals'

export const isProvisional = (key: string, matches: Match[]) =>
  key === RUNNING_COUNT && !matches.some(m => m.stage === 'final' && m.home_score !== null)

/** What a bonus question's answer is from the results entered so far. `settled` = no later result can
 *  change it. The keys are the ones the tournaments use (lib/tournaments); others give null, as does
 *  the top scorer's goals, which the sync writes straight into the answer. scripts/tips/model.py
 *  simulates the same. */
export type Fact =
  | { kind: 'number'; value: number; settled: boolean }
  | { kind: 'team'; value: number[]; settled: boolean }
  | { kind: 'choice'; value: string; settled: boolean }

export interface FactTeam {
  id: number
  code: string
  fifa_rank: number | null
}

const KNOCKOUT = ['r32', 'r16', 'qf', 'sf', 'bronze', 'final'] as const

const played = (m: Match) => m.home_score !== null && m.away_score !== null
const goals = (m: Match) => m.home_score! + m.away_score!
const has = (m: Match, id: number) => m.home_team_id === id || m.away_team_id === id

/** Shootout included; null when level without one. */
function winner(m: Match): number | null {
  const diff = m.home_score! - m.away_score! || (m.home_pens ?? 0) - (m.away_pens ?? 0)
  return diff > 0 ? m.home_team_id : diff < 0 ? m.away_team_id : null
}

export function bonusFact(key: string, matches: Match[], teams: FactTeam[]): Fact | null {
  if (!matches.some(played)) return null
  const all = matches.every(played)
  const of = (stage: string) => matches.filter(m => m.stage === stage)

  switch (key) {
    case 'sweden_goals': {
      const sweden = teams.find(x => x.code === 'SWE')
      if (!sweden) return null
      const own = matches.filter(m => has(m, sweden.id) && played(m))
      const value = own.reduce((sum, m) => sum + (m.home_team_id === sweden.id ? m.home_score! : m.away_score!), 0)
      // Out after the final or third-place match, or a lost knockout match other than a semi-final
      // (its loser still plays for third place), or when the first knockout round is set without Sweden.
      const lost = own.some(m => m.stage !== 'group' && (m.stage === 'final' || m.stage === 'bronze' ||
        (m.stage !== 'sf' && winner(m) !== null && winner(m) !== sweden.id)))
      const first = of(KNOCKOUT.find(s => of(s).length > 0) ?? 'r16')
      const missed = of('group').every(played) && first.length > 0 &&
        first.every(m => m.home_team_id !== null && m.away_team_id !== null) && !first.some(m => has(m, sweden.id))
      return { kind: 'number', value, settled: all || lost || missed }
    }
    case 'top_scoring_team': {
      const tally = new Map<number, number>()
      for (const m of matches.filter(played)) {
        if (m.home_team_id !== null) tally.set(m.home_team_id, (tally.get(m.home_team_id) ?? 0) + m.home_score!)
        if (m.away_team_id !== null) tally.set(m.away_team_id, (tally.get(m.away_team_id) ?? 0) + m.away_score!)
      }
      const most = Math.max(0, ...tally.values())
      if (most === 0) return null
      return { kind: 'team', value: [...tally].filter(([, n]) => n === most).map(([id]) => id).sort((a, b) => a - b), settled: all }
    }
    case 'late_decided_matches': {
      const done = matches.filter(played)
      // A played match without the flag is one the sync could not read; it waits for the admin.
      return { kind: 'number', value: done.filter(m => m.late_decided).length, settled: all && done.every(m => m.late_decided !== null) }
    }
    case 'group_matches_5plus_goals': {
      const group = of('group')
      return { kind: 'number', value: group.filter(m => played(m) && goals(m) >= 5).length, settled: group.every(played) }
    }
    case 'lowest_rank_in_qf': {
      const qf = of('qf')
      const ranks = qf.flatMap(m => [m.home_team_id, m.away_team_id]).filter(id => id !== null).map(id => teams.find(x => x.id === id)?.fifa_rank ?? null)
      if (ranks.length === 0 || ranks.includes(null)) return null
      return { kind: 'number', value: Math.max(...(ranks as number[])), settled: ranks.length === qf.length * 2 }
    }
    case 'last_match_4plus_goals': {
      // The rounds in the order they are played; the last one with a 4+ goal match is the answer.
      let value = 'earlier_or_none'
      for (const stage of ['qf', 'sf', 'bronze', 'final']) if (of(stage).some(m => played(m) && goals(m) >= 4)) value = stage
      return { kind: 'choice', value, settled: all }
    }
  }
  return null
}
