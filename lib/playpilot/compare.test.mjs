// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { genreGaps, inRegion, recommend, scorePredictor, sharedTitles, sortForRegion, summarize, trackRecord } from './compare.ts'

const rating = (id, score, genres = []) => ({ id, title: id, score, type: 'movie', year: 2000, genres, streaming: [] })

test('titles are matched by id, not by name', () => {
  const a = [{ ...rating('1', 8), title: 'Dune' }, { ...rating('2', 5), title: 'Solaris' }]
  const b = [{ ...rating('9', 3), title: 'Dune' }, { ...rating('2', 7), title: 'Soljaris' }]
  assert.deepEqual(sharedTitles(a, b).map(s => [s.title.id, s.a, s.b]), [['2', 5, 7]])
})

test('regions at their edges', () => {
  assert.ok(inRegion({ a: 7, b: 7 }, 'liked'))
  assert.ok(!inRegion({ a: 6, b: 10 }, 'liked'))
  assert.ok(inRegion({ a: 5, b: 5 }, 'disliked'))
  assert.ok(!inRegion({ a: 6, b: 1 }, 'disliked'))
  assert.ok(inRegion({ a: 4, b: 7 }, 'disagree'))
  assert.ok(!inRegion({ a: 5, b: 7 }, 'disagree'))
})

test('each region leads with its clearest titles', () => {
  const shared = [[5, 5], [1, 2], [2, 9], [10, 9]].map(([a, b], i) => ({ title: rating(String(i), a), a, b }))
  assert.equal(sortForRegion(shared, 'liked')[0].title.id, '3')
  assert.equal(sortForRegion(shared, 'disliked')[0].title.id, '1')
  assert.equal(sortForRegion(shared, 'disagree')[0].title.id, '2')
})

test('summary and track record', () => {
  const shared = sharedTitles([rating('1', 8), rating('2', 4), rating('3', 6)], [rating('1', 9), rating('2', 8), rating('3', 6)])
  const summary = summarize(shared)
  assert.equal(summary.withinOne, 2 / 3)
  assert.ok(Math.abs(summary.lean - -5 / 3) < 1e-9)
  assert.deepEqual(trackRecord(shared), { liked: 1, total: 2 })
  assert.equal(summarize([]), null)
})

test('recommendations skip rated titles and follow genre taste', () => {
  // a matches b on drama and scores b's horror three lower.
  const scores = [4, 5, 6, 7, 8, 9]
  const b = scores.flatMap(s => [rating(`d${s}`, s, ['Drama']), rating(`h${s}`, s, ['Horror'])])
  const a = scores.flatMap(s => [rating(`d${s}`, s, ['Drama']), rating(`h${s}`, s - 3, ['Horror'])])
  const recs = recommend(a, [...b, rating('newHorror', 9, ['Horror']), rating('newDrama', 9, ['Drama']), rating('meh', 7, ['Drama'])])
  assert.deepEqual(recs.map(r => r.title.id), ['newDrama', 'newHorror'])
  assert.ok(recs[0].expected > recs[1].expected + 1)
  assert.deepEqual(genreGaps(sharedTitles(a, b)).map(g => [g.genre, g.b - g.a]), [['Horror', 3], ['Drama', 0]])
})

test('no expected score when little is shared; their score decides the order', () => {
  assert.equal(scorePredictor(sharedTitles([rating('1', 8)], [rating('1', 8)])), null)
  const recs = recommend([], [rating('x', 8), rating('y', 10)])
  assert.deepEqual(recs.map(r => [r.title.id, r.expected]), [['y', null], ['x', null]])
})
