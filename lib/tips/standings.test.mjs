// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupStandings, inconsistencies, predictedPoints } from './standings.ts'

const match = (home, away, hs, as, stage = 'group') => ({ stage, home_team_id: home, away_team_id: away, home_score: hs, away_score: as })

test('points, goal difference, then goals scored', () => {
  const table = groupStandings([1, 2, 3, 4], [
    match(1, 2, 1, 0), match(3, 4, 4, 3), match(1, 3, 0, 1), match(2, 4, 2, 2), match(4, 1, null, null), match(1, 2, 9, 0, 'r16'),
  ])
  assert.deepEqual(table.map(r => [r.teamId, r.played, r.won, r.drawn, r.lost, r.scored, r.conceded, r.points]), [
    [3, 2, 2, 0, 0, 5, 3, 6],
    [1, 2, 1, 0, 1, 1, 1, 3],
    [4, 2, 0, 1, 1, 5, 6, 1],
    [2, 2, 0, 1, 1, 2, 3, 1],
  ])
})

test('teams without matches are listed', () => {
  assert.deepEqual(groupStandings([7, 8], []).map(r => [r.teamId, r.played]), [[7, 0], [8, 0]])
})

const order = ['r16', 'qf', 'sf', 'final', 'bronze', 'champion']

test('consistent and empty picks give no warnings', () => {
  assert.deepEqual(inconsistencies(order, {}), [])
  assert.deepEqual(inconsistencies(order, { r16: [1, 2, 3, 4], qf: [1, 2, 3], sf: [1, 2, 3], final: [1, 2], bronze: [3], champion: [1] }), [])
  assert.deepEqual(inconsistencies(order, { final: [1, 2], champion: [1] }), [])
})

test('each mismatch is reported once', () => {
  assert.deepEqual(inconsistencies(order, { r16: [1, 2], qf: [1, 9], sf: [1, 9], final: [1], bronze: [1], champion: [9] }), [
    { kind: 'missing', teamId: 9, stage: 'qf', previous: 'r16' },
    { kind: 'missing', teamId: 9, stage: 'champion', previous: 'final' },
    { kind: 'bronze', teamId: 1 },
  ])
})

test('a tournament without a third-place match', () => {
  assert.deepEqual(inconsistencies(['r16', 'qf', 'sf', 'final', 'champion'], { final: [1, 2], champion: [3] }),
    [{ kind: 'missing', teamId: 3, stage: 'champion', previous: 'final' }])
})

test('predicted group points from 1X2 picks', () => {
  const m = (id, home, away, stage = 'group') => ({ id, stage, home_team_id: home, away_team_id: away })
  const table = predictedPoints([m(1, 1, 2), m(2, 3, 4), m(3, 1, 3), m(4, 2, 4), m(5, 1, 2, 'r16')], { 1: '1', 2: 'X', 3: '2', 5: '2' })
  assert.deepEqual(Object.fromEntries(table), { 1: 3, 3: 4, 4: 1 })  // match 4 unpicked; the r16 pick is ignored
})
