// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sharedTitles } from './compare.ts'
import { dummyRatings } from './dummyRatings.ts'

test('a username always gets the same ratings, and others get different ones on the same titles', () => {
  assert.deepEqual(dummyRatings('hugo'), dummyRatings('hugo'))
  const shared = sharedTitles([dummyRatings('hugo'), dummyRatings('anna')])
  assert.ok(shared.length >= 10)
  assert.ok(shared.some(({ scores: [a, b] }) => a !== b))
  for (const r of dummyRatings('hugo')) assert.ok(Number.isInteger(r.score) && r.score >= 1 && r.score <= 10)
})

test('special usernames', () => {
  assert.equal(dummyRatings('empty').length, 0)
  assert.equal(dummyRatings('tiny').length, 5)
})
