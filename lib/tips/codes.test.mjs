// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchCodes } from './codes.ts'

test('codes count within each round', () => {
  const stages = [...Array(48).fill('group'), ...Array(8).fill('r16'), ...Array(4).fill('qf'), 'sf', 'sf', 'bronze', 'final']
  const codes = matchCodes(stages.map((stage, i) => ({ match_no: i + 1, stage })).reverse())
  assert.deepEqual([1, 48, 49, 56, 57, 60, 61, 62, 63, 64].map(n => codes.get(n)), ['G1', 'G48', 'R16-1', 'R16-8', 'Q1', 'Q4', 'S1', 'S2', 'Third place', 'Final'])
})
