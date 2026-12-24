// node --test "lib/**/*.test.mjs"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agreement, closestPair, TARGET_SHARES, genreScores, groupTitles, inRegion, ratingStyle, recommend, recommendForGroup, scorePredictor, scoreRange, sharedTitles, sortForRegion, trackRecord } from './compare.ts'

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

test('agreement and track record', () => {
  const a = [rating('1', 8), rating('2', 4), rating('3', 6)]
  const b = [rating('1', 9), rating('2', 8), rating('3', 6)]
  assert.equal(agreement(sharedTitles([a, b])), 2 / 3)
  assert.deepEqual(trackRecord(a, b), { liked: 1, total: 2 })
  assert.equal(agreement([]), null)
})

test('recommendations skip rated titles and follow genre taste', () => {
  // a matches b on drama and scores b's horror three lower.
  const b = SCORES.flatMap(s => [rating(`d${s}`, s, ['Drama']), rating(`h${s}`, s, ['Horror'])])
  const a = SCORES.flatMap(s => [rating(`d${s}`, s, ['Drama']), rating(`h${s}`, s - 3, ['Horror'])])
  const recs = recommend(a, [[...b, rating('newHorror', 9, ['Horror']), rating('newDrama', 9, ['Drama']), rating('meh', 7, ['Drama'])]])
  assert.deepEqual(recs.map(r => r.title.id), ['newDrama', 'newHorror'])
  assert.ok(recs[0].expected > recs[1].expected + 1)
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

test('genre scores weigh the average by how much was rated', () => {
  const many = (genre, count, score) => Array.from({ length: count }, (_, i) => rating(`${genre}${i}`, score, [genre]))
  const fan = [...many('Horror', 100, 7), ...many('Drama', 15, 7.5), ...many('War', 2, 9)]
  const visitor = [...many('Horror', 4, 8), ...many('Drama', 2, 9), ...many('War', 2, 9)]
  const hater = many('Horror', 100, 3)
  const [horror, drama, ...rest] = genreScores([fan, visitor, hater])
  assert.equal(horror.genre, 'Horror')
  const [a, b, c] = horror.tastes.map(t => t.score)
  assert.ok(a > b && b > 5.5 && c < 5.5)
  // Fifteen ratings is halfway from 5.5 to the average; too few is blank, and nobody with enough means no row.
  assert.deepEqual([drama.tastes[0].score, drama.tastes[1], drama.tastes[2]], [6.5, null, null])
  assert.deepEqual(drama.counts, [15, 2, 0])
  assert.deepEqual(rest, [])
})

test('rating style against the target', () => {
  const give = scores => scores.map((score, i) => rating(`t${i}`, score))
  const onTarget = TARGET_SHARES.flatMap((share, i) => Array(Math.round(share * 200)).fill(i + 1))
  assert.ok(Math.abs(TARGET_SHARES.reduce((a, b) => a + b) - 1) < 1e-9)
  assert.deepEqual(ratingStyle(give(onTarget)).style, { level: 2, range: null })
  assert.deepEqual(ratingStyle(give(Array(20).fill(9))).style, { level: 4, range: 'Narrow range' })
  assert.deepEqual(ratingStyle(give([1, 1, 1, 1, 1, 10, 10, 10, 10, 10])).style, { level: 0, range: 'Wide range' })
  assert.equal(ratingStyle(give(Array(20).fill(6.5))).style.level, 1)
  const few = ratingStyle(give([7, 7, 8]))
  assert.equal(few.style, null)
  assert.deepEqual(few.counts, [0, 0, 0, 0, 0, 0, 2, 1, 0, 0])
  assert.equal(ratingStyle([]).average, null)
})

test('closest pair ignores pairs with too little in common', () => {
  const a = Array.from({ length: 10 }, (_, i) => rating(`t${i}`, 6))
  const b = a.map((r, i) => ({ ...r, score: i < 5 ? 6 : 9 }))
  assert.deepEqual(closestPair([a, [rating('t0', 6)], b]), { pair: [0, 2], agreement: 0.5 })
  assert.equal(closestPair([a, [rating('t0', 6)]]), null)
})

test('five or more people need half of them to have rated a title', () => {
  const everyone = [1, 2, 3, 4, 5].map(score => [rating('all', score)])
  const people = everyone.map((ratings, i) => [...ratings, ...(i < 3 ? [rating('three', 8)] : []), ...(i < 2 ? [rating('two', 8)] : [])])
  assert.deepEqual(groupTitles(people).map(t => [t.title.id, t.scores]), [['all', [1, 2, 3, 4, 5]], ['three', [8, 8, 8, null, null]]])
  assert.deepEqual(groupTitles(people.slice(0, 4)).map(t => t.title.id), ['all'])
  assert.ok(inRegion([8, 8, 8, null, null], 'liked'))
  assert.equal(agreement(groupTitles(people)), 0.5)
})

test('score range rounds out to half points and is at least a point wide', () => {
  assert.deepEqual(scoreRange([5.2, 7.1]), [5, 7.5])
  assert.deepEqual(scoreRange([2.3, 6]), [2, 6])
  assert.deepEqual(scoreRange([5.6]), [5.5, 6.5])
  assert.deepEqual(scoreRange([6]), [6, 7])
  assert.deepEqual(scoreRange([9.8]), [9, 10])
})

test('group recommendations come from the pool users who predict each member', () => {
  const base = Array.from({ length: 12 }, (_, i) => `s${i}`)
  const like = (offset, extra = []) => [...base.map((id, i) => rating(id, 4 + (i % 6) + offset)), ...extra]
  // Ann and Bo rate like the first pool user, so its 9 for "hit" should carry; the contrarian's
  // scores run the other way, so its 2 for "flop" also says they'd like it least.
  const ann = like(0)
  const bo = like(0).map(r => ({ ...r, score: Math.min(10, r.score + 0.5) }))
  const twin = like(0, [rating('hit', 9), rating('flop', 2), rating('seen', 9)])
  const twin2 = like(0, [rating('hit', 8), rating('flop', 3)])
  const stranger = [rating('hit', 1)] // shares nothing, so it's never used
  const { picks, missing } = recommendForGroup([ann, [...bo, rating('seen', 4)]], [twin, twin2, stranger])
  assert.deepEqual(missing, [])
  assert.deepEqual(picks.map(p => p.title.id), ['hit', 'flop'])
  for (const p of picks) assert.equal(p.least, Math.min(...p.expected))
  assert.ok(picks[0].least > 7 && picks[0].least <= 10)
})

test('group recommendations keep the best by average as well as by lowest', () => {
  const own = name => Array.from({ length: 12 }, (_, i) => rating(`${name}${i}`, 4 + (i % 6)))
  const [ann, bo] = [own('a'), own('b')]
  // Each pool user shares titles with one of them only: "split" is loved by those like Ann.
  const likeAnn = [...ann, rating('even', 7), rating('split', 10)]
  const likeBo = [...bo, rating('even', 7), rating('split', 5)]
  const pool = [likeAnn, likeAnn, likeBo, likeBo]
  const all = recommendForGroup([ann, bo], pool).picks
  const best = key => all.reduce((x, y) => (y[key] > x[key] ? y : x)).title.id
  assert.notEqual(best('least'), best('average'))
  const kept = recommendForGroup([ann, bo], pool, 1).picks.map(p => p.title.id)
  assert.deepEqual(new Set(kept), new Set([best('least'), best('average')]))
})

test('group recommendations need every member to be predictable, and enough estimates', () => {
  const base = Array.from({ length: 12 }, (_, i) => rating(`s${i}`, 4 + (i % 6)))
  const pool = [[...base, rating('one', 9)], [...base, rating('two', 9)], [...base, rating('two', 8)]]
  assert.deepEqual(recommendForGroup([base, base], pool).picks.map(p => p.title.id), ['two'])
  assert.deepEqual(recommendForGroup([base, [rating('x', 5)]], pool), { picks: [], missing: [1] })
})
