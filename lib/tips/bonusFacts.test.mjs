// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bonusFact, isProvisional } from './bonusFacts.ts'

const SWE = 1
const teams = [{ id: 1, code: 'SWE', fifa_rank: 3 }, { id: 2, code: 'NOR', fifa_rank: 12 }, { id: 3, code: 'JPN', fifa_rank: 8 }, { id: 4, code: 'ESP', fifa_rank: 30 }]
let no = 0
const m = (stage, home, away, score = null, extra = {}) => ({
  id: ++no, match_no: no, stage, home_team_id: home, away_team_id: away,
  home_score: score?.[0] ?? null, away_score: score?.[1] ?? null, home_pens: null, away_pens: null, late_decided: score ? false : null, ...extra,
})

test('nothing before the first result, and unknown keys never', () => {
  assert.equal(bonusFact('sweden_goals', [m('group', 1, 2)], teams), null)
  assert.equal(bonusFact('top_scorer_goals', [m('group', 1, 2, [1, 0])], teams), null)
})

test("Sweden's goals count until Sweden is out", () => {
  const group = [m('group', SWE, 2, [3, 1]), m('group', 3, 4, [2, 2])]
  assert.deepEqual(bonusFact('sweden_goals', [...group, m('qf', SWE, 3)], teams), { kind: 'number', value: 3, settled: false })
  // a lost semi-final still leaves the third-place match
  const semi = [...group, m('sf', SWE, 3, [0, 1]), m('bronze', SWE, 4)]
  assert.equal(bonusFact('sweden_goals', semi, teams).settled, false)
  semi[3] = m('bronze', SWE, 4, [2, 2], { home_pens: 3, away_pens: 4 })
  assert.deepEqual(bonusFact('sweden_goals', semi, teams), { kind: 'number', value: 5, settled: true })
  // knocked out on penalties in a quarter-final
  assert.equal(bonusFact('sweden_goals', [...group, m('qf', 3, SWE, [1, 1], { home_pens: 5, away_pens: 4 }), m('sf', 3, 2)], teams).settled, true)
  // not in the first knockout round once it is set
  assert.equal(bonusFact('sweden_goals', [...group, m('qf', 2, 3), m('qf', 4, 2)], teams).settled, true)
  assert.equal(bonusFact('sweden_goals', [...group, m('qf', 2, 3), m('qf', 4, null)], teams).settled, false)
  assert.equal(bonusFact('sweden_goals', group, [teams[1]]), null)  // Sweden not in the tournament
})

test('top-scoring team includes ties', () => {
  const fact = bonusFact('top_scoring_team', [m('group', 1, 2, [2, 0]), m('group', 3, 4, [2, 1]), m('final', 1, 3)], teams)
  assert.deepEqual(fact, { kind: 'team', value: [1, 3], settled: false })
})

test('late-decided and 5+ goal matches', () => {
  const ms = [m('group', 1, 2, [3, 2], { late_decided: true }), m('group', 3, 4, [1, 0]), m('final', 1, 3, [1, 0], { late_decided: null })]
  assert.deepEqual(bonusFact('late_decided_matches', ms, teams), { kind: 'number', value: 1, settled: false })  // a flag is missing
  ms[2].late_decided = false
  assert.equal(bonusFact('late_decided_matches', ms, teams).settled, true)
  assert.deepEqual(bonusFact('group_matches_5plus_goals', ms, teams), { kind: 'number', value: 1, settled: true })
})

test('lowest-ranked quarter-finalist once the teams are known', () => {
  const ms = [m('group', 1, 2, [1, 0]), m('qf', 1, 4), m('qf', 2, null)]
  assert.deepEqual(bonusFact('lowest_rank_in_qf', ms, teams), { kind: 'number', value: 30, settled: false })
  ms[2].away_team_id = 3
  assert.equal(bonusFact('lowest_rank_in_qf', ms, teams).settled, true)
  assert.equal(bonusFact('lowest_rank_in_qf', [m('group', 1, 2, [1, 0]), m('qf', null, null)], teams), null)
})

test('last match with four goals or more goes by round', () => {
  const ms = [m('group', 1, 2, [4, 0]), m('qf', 1, 2, [3, 1]), m('sf', 1, 3, [1, 0]), m('bronze', 3, 2, [2, 2], { home_pens: 1, away_pens: 0 }), m('final', 1, 4)]
  assert.deepEqual(bonusFact('last_match_4plus_goals', ms, teams), { kind: 'choice', value: 'bronze', settled: false })
  ms[4] = m('final', 1, 4, [1, 0])
  assert.deepEqual(bonusFact('last_match_4plus_goals', ms, teams), { kind: 'choice', value: 'bronze', settled: true })
})

test("the top scorer's goals are provisional until the final is played", () => {
  const ms = [m('group', 1, 2, [1, 0]), m('final', 1, 3)]
  assert.equal(isProvisional('top_scorer_goals', ms), true)
  assert.equal(isProvisional('sweden_goals', ms), false)
  ms[1] = m('final', 1, 3, [2, 1])
  assert.equal(isProvisional('top_scorer_goals', ms), false)
})
