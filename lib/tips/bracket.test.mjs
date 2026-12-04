// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bracketPlan } from './bracket.ts'
import { predictedPoints } from './standings.ts'

// Four groups of two (A1 A2, B1 B2, ...), the top two of each to the quarter-finals.
const teams = ['A', 'B', 'C', 'D'].flatMap((g, gi) => [1, 2].map(n => ({ id: gi * 10 + n, code: g + n, name: g + n, group_letter: g, fifa_rank: gi * 2 + n })))
const id = code => teams.find(t => t.code === code).id
const ko = (no, stage, home, away) => ({ id: no, match_no: no, stage, home_source: home, away_source: away, home_team_id: null, away_team_id: null, home_score: null, away_score: null })
const group = (no, home, away) => ({ ...ko(no, 'group', null, null), group_letter: home[0], home_team_id: id(home), away_team_id: id(away) })
const matches = [
  group(1, 'A1', 'A2'), group(2, 'B1', 'B2'), group(3, 'C1', 'C2'), group(4, 'D1', 'D2'),
  ko(11, 'qf', '1A', '2B'), ko(12, 'qf', '1C', '2D'), ko(13, 'qf', '1B', '2A'), ko(14, 'qf', '1D', '2C'),
  ko(21, 'sf', 'W11', 'W12'), ko(22, 'sf', 'W13', 'W14'),
  ko(31, 'bronze', 'L21', 'L22'), ko(32, 'final', 'W21', 'W22'),
]
const stages = [['qf', 8], ['sf', 4], ['final', 2], ['bronze', 1], ['champion', 1]].map(([stage, slots], i) => ({ stage, slots, sort_order: i, multiplier: 1 }))
const tournament = { best_thirds: 0, advance_per_group: 2 }
const all = teams.map(t => t.id)
const plan = (stagePicks, matchPicks = {}) => bracketPlan(tournament, stages, teams, matches, { matches: matchPicks, stages: { qf: all, ...stagePicks }, bonus: {} }, predictedPoints(matches, matchPicks))
const sides = (p, stage) => p.slots[stage].map(s => s.sides.map(x => x && teams.find(t => t.id === x).code))
const shown = (p, stage) => p.slots[stage].map(s => s.team && teams.find(t => t.id === s.team).code)

test('semi-final fields follow the group places from the 1X2 picks', () => {
  // No group picks: FIFA ranking decides, so A1 wins group A. A 2 in match 1 makes A2 the winner.
  assert.deepEqual(sides(plan({}), 'sf'), [['A1', 'B2'], ['C1', 'D2'], ['B1', 'A2'], ['D1', 'C2']])
  assert.deepEqual(sides(plan({}, { 1: '2' }), 'sf')[0], ['A2', 'B2'])
})

test('picks go to the field they can come from, the rest to free fields', () => {
  const p = plan({ sf: [id('D1'), id('B2'), id('C1')] })
  assert.deepEqual(shown(p, 'sf'), ['B2', 'C1', undefined, 'D1'])
  const odd = plan({ sf: [id('A2'), id('B1')] })  // both come from match 13
  // A2 fits its own field; B1 fits none that is free, so it takes the first free one.
  assert.deepEqual(shown(odd, 'sf'), ['B1', undefined, 'A2', undefined])
  assert.deepEqual(odd.meetings.map(m => [m.stage, m.feeder.match_no]), [['sf', 13]])
})

test('the final, third place and champion build on the rounds before', () => {
  const p = plan({ sf: [id('A1'), id('C1'), id('B1'), id('D1')], final: [id('A1'), id('D1')], bronze: [id('C1')], champion: [id('D1')] })
  assert.deepEqual(sides(p, 'final'), [['A1', 'C1'], ['B1', 'D1']])
  assert.deepEqual(sides(p, 'bronze'), [['C1', 'B1']])  // the two beaten semi-finalists
  assert.deepEqual(sides(p, 'champion'), [['A1', 'D1']])
  assert.deepEqual(p.meetings, [])
  const open = plan({ sf: [id('A1'), id('C1')] })
  assert.deepEqual(sides(open, 'bronze'), [[null, null]])  // no finalists picked yet
})

test('formats with best third-placed teams get no plan', () => {
  assert.equal(bracketPlan({ ...tournament, best_thirds: 4 }, stages, teams, matches, { matches: {}, stages: {}, bonus: {} }, new Map()), null)
})
