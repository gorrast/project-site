import type { Match, Picks, Stage, StageConfig, Team, Tournament } from './types'

/** One field in a later knockout round, tied to the match whose winner goes there. */
export interface Slot {
  /** "W49": the winner of match 49 */
  key: string
  feeder: Match
  /** The feeder's two teams in the player's own scenario, null where their picks do not say */
  sides: [number | null, number | null]
  /** The pick shown in this field */
  team?: number
}

/** Two picks in one round that would have to play each other in the round before. */
export interface Meeting {
  stage: Stage
  teams: [number, number]
  feeder: Match
}

export interface Plan {
  slots: Partial<Record<Stage, Slot[]>>
  meetings: Meeting[]
}

const GROUP_PLACE = /^[12][A-Z]$/

/**
 * What the player's picks mean for the bracket: guidance only, the picks stay free.
 *
 * Group places come from the first-round picks, ordered as the round-of-16 picker orders them (group
 * points from the player's 1X2 picks, then FIFA ranking). Each later round's fields follow the
 * bracket wiring (home_source / away_source), and each pick is shown in the field whose match it can
 * come from; a pick that fits none goes in the first free field.
 *
 * null for formats with best third-placed teams: which third goes where depends on which groups
 * they come from, which this does not model.
 */
export function bracketPlan(
  tournament: Tournament, stages: StageConfig[], teams: Team[], matches: Match[], picks: Picks,
  /** predictedPoints(matches, picks.matches) */
  points: Map<number, number>,
): Plan | null {
  if (tournament.best_thirds > 0 || stages.length < 2) return null
  const byNo = new Map(matches.map(m => [m.match_no, m]))
  const first = picks.stages[stages[0].stage] ?? []

  // "1A" / "2A": the player's first-round picks from group A, best placed first.
  const place = new Map<string, number>()
  for (const letter of new Set(teams.map(t => t.group_letter))) {
    const ranked = teams
      .filter(t => t.group_letter === letter && first.includes(t.id))
      .sort((a, b) => (points.get(b.id) ?? 0) - (points.get(a.id) ?? 0) || (a.fifa_rank ?? 999) - (b.fifa_rank ?? 999) || a.name.localeCompare(b.name))
    ranked.forEach((t, i) => place.set(`${i + 1}${letter}`, t.id))
  }

  const placed = new Map<string, number>() // slot key -> team, filled round by round
  const sidesOf = (m: Match): [number | null, number | null] => [resolve(m.home_source), resolve(m.away_source)]
  function resolve(source: string | null): number | null {
    if (!source) return null
    if (GROUP_PLACE.test(source)) return place.get(source) ?? null
    const feeder = byNo.get(Number(source.slice(1)))
    if (!feeder) return null
    if (source[0] === 'W') return placed.get(source) ?? null
    if (source[0] === 'L') {
      // The loser is the feeder's other team, once the player has picked its winner.
      const winner = placed.get(`W${feeder.match_no}`)
      const [a, b] = sidesOf(feeder)
      return winner === undefined ? null : winner === a ? b : winner === b ? a : null
    }
    return null
  }

  const ofStage = (stage: string) => matches.filter(m => m.stage === stage).sort((a, b) => a.match_no - b.match_no)
  const keysFor = (stage: Stage): string[] => {
    if (stage === 'champion') return ofStage('final').map(m => `W${m.match_no}`)
    if (stage === 'bronze') return ofStage('bronze').map(m => `W${m.match_no}`)
    return ofStage(stage).flatMap(m => [m.home_source ?? '', m.away_source ?? ''])
  }

  const plan: Plan = { slots: {}, meetings: [] }
  // The third-place winner needs the final's picks, so the rounds are taken in bracket order.
  const order = [...stages.slice(1)].sort((a, b) => Number(a.stage === 'champion') - Number(b.stage === 'champion'))
  for (const stage of order) {
    const keys = keysFor(stage.stage)
    const feeders = keys.map(k => (k.startsWith('W') ? byNo.get(Number(k.slice(1))) : undefined))
    if (keys.length !== stage.slots || feeders.some(f => !f)) return null
    const slots: Slot[] = keys.map((key, i) => ({ key, feeder: feeders[i]!, sides: sidesOf(feeders[i]!) }))
    const left = [...(picks.stages[stage.stage] ?? [])]
    for (const slot of slots) {
      const fit = left.find(id => slot.sides.includes(id))
      if (fit !== undefined) {
        slot.team = fit
        left.splice(left.indexOf(fit), 1)
      }
    }
    for (const slot of slots) if (slot.team === undefined && left.length) slot.team = left.shift()
    for (const slot of slots) if (slot.team !== undefined) placed.set(slot.key, slot.team)
    const picked = picks.stages[stage.stage] ?? []
    for (const slot of slots) {
      const [a, b] = slot.sides
      if (a !== null && b !== null && picked.includes(a) && picked.includes(b)) plan.meetings.push({ stage: stage.stage, teams: [a, b], feeder: slot.feeder })
    }
    plan.slots[stage.stage] = slots
  }
  return plan
}
