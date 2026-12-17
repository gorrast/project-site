// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { genreGaps, inRegion, recommend, scorePredictor, sharedTitles, sortForRegion, summarize, trackRecord } from './compare.ts'

const rating = (id, score, genres = []) => ({ id, title: id, score, type: 'movie', year: 2000, genres, streaming: [] })
const SCORES = [4, 5, 6, 7, 8, 9]

test('titles are matched by id, not by name, and everyone must have rated them', () => {
  const a = [{ ...rating('1', 8), title: 'Dune' }, { ...rating('2', 5), title: 'Solaris' }]
  const b = [{ ...rating('9', 3), title: 'Dune' }, { ...rating('2', 7), title: 'Soljaris' }]
  assert.deepEqual(sharedTitles([a, b]).map(s => [s.title.id, s.scores]), [['2', [5, 7]]])
  assert.deepEqual(sharedTitles([a, b, [rating('2', 9)]]).map(s => s.scores), [[5, 7, 9]])
  assert.deepEqual(sharedTitles([a, b, [rating('1', 9)]]), [])
})

test('regions at their edges', () => {
  assert.ok(inRegion([7, 7], 'liked'))
  assert.ok(!inRegion([6, 10], 'liked'))
  assert.ok(inRegion([5, 5], 'disliked'))
  assert.ok(!inRegion([6, 1], 'disliked'))
  assert.ok(inRegion([4, 7], 'disagree'))
  assert.ok(!inRegion([5, 7], 'disagree'))
  assert.ok(inRegion([6, 4, 7], 'disagree'))
  assert.ok(!inRegion([9, 9, 6], 'liked'))
})

test('each region leads with its clearest titles', () => {
  const shared = [[5, 5], [1, 2], [2, 9], [10, 9]].map((scores, i) => ({ title: rating(String(i), scores[0]), scores }))
  assert.equal(sortForRegion(shared, 'liked')[0].title.id, '3')
  assert.equal(sortForRegion(shared, 'disliked')[0].title.id, '1')
  assert.equal(sortForRegion(shared, 'disagree')[0].title.id, '2')
})

test('summary and track record', () => {
  const a = [rating('1', 8), rating('2', 4), rating('3', 6)]
  const b = [rating('1', 9), rating('2', 8), rating('3', 6)]
  const summary = summarize(sharedTitles([a, b]))
  assert.equal(summary.withinOne, 2 / 3)
  assert.deepEqual(summary.averages.map(v => v.toFixed(2)), ['6.00', '7.67'])
  assert.deepEqual(trackRecord(a, b), { liked: 1, total: 2 })
  assert.equal(summarize([]), null)
})

test('recommendations skip rated titles and follow genre taste', () => {
  // a matches b on drama and scores b's horror three lower.
  const b = SCORES.flatMap(s => [rating(`d${s}`, s, ['Drama']), rating(`h${s}`, s, ['Horror'])])
  const a = SCORES.flatMap(s => [rating(`d${s}`, s, ['Drama']), rating(`h${s}`, s - 3, ['Horror'])])
  const recs = recommend(a, [[...b, rating('newHorror', 9, ['Horror']), rating('newDrama', 9, ['Drama']), rating('meh', 7, ['Drama'])]])
  assert.deepEqual(recs.map(r => r.title.id), ['newDrama', 'newHorror'])
  assert.ok(recs[0].expected > recs[1].expected + 1)
  assert.deepEqual(genreGaps(sharedTitles([a, b])).map(g => [g.genre, g.averages[1] - g.averages[0]]), [['Horror', 3], ['Drama', 0]])
})

test('several people: agreement raises the score, a low score from another lowers it', () => {
  // Three people whose scores sit one point either side of a's.
  const a = Array.from({ length: 24 }, (_, i) => rating(`t${i}`, SCORES[i % 6]))
  const near = offset => a.map((r, i) => ({ ...r, score: r.score + ((i + offset) % 2 ? 1 : -1) }))
  const b = [...near(0), rating('both', 9), rating('split', 9), rating('one', 9)]
  const c = [...near(1), rating('both', 9), rating('split', 3)]
  const recs = recommend(a, [b, c])
  assert.deepEqual(recs.map(r => r.title.id), ['both', 'one', 'split'])
  assert.deepEqual(recs.map(r => r.scores), [[9, 9], [9, null], [9, 3]])
  // With one person's score the estimate is that person's own line.
  const { predict } = scorePredictor(a, b)
  assert.ok(Math.abs(recs[1].expected - predict(rating('one', 9), 9)) < 1e-9)
})

test('no expected score when little is shared; their score decides the order', () => {
  assert.equal(scorePredictor([rating('1', 8)], [rating('1', 8)]), null)
  const recs = recommend([], [[rating('x', 8), rating('y', 10)]])
  assert.deepEqual(recs.map(r => [r.title.id, r.expected]), [['y', null], ['x', null]])
})

test('someone who gives every title the same score is expected to do it again', () => {
  const b = Array.from({ length: 12 }, (_, i) => rating(`t${i}`, 1 + (i % 10)))
  const recs = recommend(b.map(r => ({ ...r, score: 7 })), [[...b, rating('new', 10)]])
  assert.equal(recs[0].expected, 7)
})
