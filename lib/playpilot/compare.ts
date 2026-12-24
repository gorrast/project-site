import type { PlayPilotRating } from '@/components/playpilot/types'

export const MAX_PEOPLE = 10
export const LIKED_MIN = 7
export const DISLIKED_MAX = 5
export const DISAGREE_GAP = 3
export const RECOMMEND_MIN = 8
/** Below this many titles, conclusions about someone's scores are mostly noise. */
export const MIN_SHARED = 10
export const MIN_TITLES_PER_GENRE = 3
/** Middle of the 1–10 scale: where a genre score starts before any ratings count. */
export const NEUTRAL_SCORE = 5.5
/** With this many ratings in a genre, its score is halfway from neutral to their average. */
const GENRE_HALFWAY = 15

/** A title everyone compared has rated. `scores` follows the order of the people. */
export interface SharedTitle {
  title: PlayPilotRating
  scores: number[]
}

/** A title most of a larger group has rated. Null for those who haven't. */
export interface GroupTitle {
  title: PlayPilotRating
  scores: (number | null)[]
}

export type Region = 'liked' | 'disliked' | 'disagree'

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)
const mean = (values: number[]) => sum(values) / values.length
const spread = (scores: number[]) => Math.max(...scores) - Math.min(...scores)
const known = (scores: (number | null)[]) => scores.filter(score => score !== null)

export function sharedTitles(people: PlayPilotRating[][]): SharedTitle[] {
  const [first, ...rest] = people
  const others = rest.map(ratings => new Map(ratings.map(r => [r.id, r.score])))
  return first.flatMap(title => {
    const scores = [title.score, ...others.map(o => o.get(title.id))]
    return scores.every(score => score !== undefined) ? [{ title, scores }] : []
  })
}

/** How many of `size` people must have rated a title for it to count. Larger groups rarely share one in full. */
export const ratersNeeded = (size: number) => (size <= 4 ? size : Math.ceil(size / 2))

export function groupTitles(people: PlayPilotRating[][]): GroupTitle[] {
  const needed = ratersNeeded(people.length)
  if (needed === people.length) return sharedTitles(people)

  const titles = new Map<string, GroupTitle>()
  people.forEach((ratings, i) => {
    for (const title of ratings) {
      const entry = titles.get(title.id) ?? { title, scores: people.map(() => null) }
      entry.scores[i] = title.score
      titles.set(title.id, entry)
    }
  })
  return [...titles.values()].filter(t => known(t.scores).length >= needed)
}

/** Looks only at those who have rated the title. */
export function inRegion(all: (number | null)[], region: Region): boolean {
  const scores = known(all)
  switch (region) {
    case 'liked': return Math.min(...scores) >= LIKED_MIN
    case 'disliked': return Math.max(...scores) <= DISLIKED_MAX
    case 'disagree': return spread(scores) >= DISAGREE_GAP
  }
}

/** Puts the titles that best show the region first. */
export function sortForRegion(titles: GroupTitle[], region: Region): GroupTitle[] {
  const rank = (title: GroupTitle) => {
    const scores = known(title.scores)
    return region === 'disagree' ? spread(scores) : region === 'disliked' ? -mean(scores) : mean(scores)
  }
  return [...titles].sort((x, y) => rank(y) - rank(x) || known(y.scores).length - known(x.scores).length || x.title.title.localeCompare(y.title.title))
}

/** The share of titles where all scores are at most one point apart. Null without shared titles. */
export function agreement(titles: GroupTitle[]): number | null {
  if (titles.length === 0) return null
  return titles.filter(t => spread(known(t.scores)) <= 1).length / titles.length
}

/** The two people who agree most, as places in `people`. Null if no pair shares enough titles. */
export function closestPair(people: PlayPilotRating[][]) {
  const pairs = people.flatMap((a, i) => people.slice(i + 1).map((b, j) => ({ pair: [i, i + 1 + j], shared: sharedTitles([a, b]) })))
  const best = pairs
    .filter(p => p.shared.length >= MIN_SHARED)
    .map(p => ({ pair: p.pair, agreement: agreement(p.shared) ?? 0 }))
    .sort((x, y) => y.agreement - x.agreement)
  return best[0] ?? null
}

/**
 * The spread to aim for, as the percentage at each score from 1 to 10. The mean is 7.1.
 * Based on the average of 387 public profiles with at least 50 ratings (December 2026):
 * 0.4, 0.5, 0.9, 2.2, 5.6, 13.1, 27.0, 28.9, 14.6, 6.9, with mean 7.4. People rate too kindly,
 * so a bit over a quarter of each share is moved one score down, which puts 10 at 5%.
 */
const TARGET_PERCENT = [0.5, 0.6, 1.3, 3.1, 7.7, 16.9, 27.5, 25.0, 12.4, 5.0]
export const TARGET_SHARES = TARGET_PERCENT.map(p => p / sum(TARGET_PERCENT))

/** The half points around all the scores, so a track can zoom in on the part of the scale in use. */
export function scoreRange(scores: number[]): [from: number, to: number] {
  const from = Math.floor(Math.min(...scores) * 2) / 2
  const to = Math.ceil(Math.max(...scores) * 2) / 2
  // At least a point wide, so tiny differences don't look large.
  return to - from >= 1 ? [from, to] : from >= 9 ? [9, 10] : [from, from + 1]
}

export const RATING_LEVELS = ['Very harsh', 'Harsh', 'Normal', 'Generous', 'Very generous']
/** The 10th, 25th, 75th and 90th percentile of those profiles' averages, moved down 0.3 like the target. */
const LEVEL_LIMITS = [6.4, 6.75, 7.45, 7.7]
/** Nine in ten of the profiles have a standard deviation above the first, and nine in ten below the second. */
const USUAL_WIDTH = [1, 1.8]

/** Compares someone's scores with the target. Null below MIN_SHARED ratings. */
function describeStyle(scores: number[]) {
  if (scores.length < MIN_SHARED) return null
  const average = mean(scores)
  const width = Math.sqrt(mean(scores.map(s => (s - average) ** 2)))
  return {
    /** Place in RATING_LEVELS. */
    level: LEVEL_LIMITS.filter(limit => average >= limit).length,
    range: width < USUAL_WIDTH[0] ? 'Narrow range' : width > USUAL_WIDTH[1] ? 'Wide range' : null,
  }
}

/** How one person uses the scale. `counts` has their number of ratings at each score from 1 to 10. */
export function ratingStyle(ratings: PlayPilotRating[]) {
  const scores = ratings.map(r => r.score)
  return {
    counts: Array.from({ length: 10 }, (_, i) => scores.filter(s => Math.round(s) === i + 1).length),
    average: scores.length > 0 ? mean(scores) : null,
    style: describeStyle(scores),
  }
}

/** Of the titles `from` would recommend that `to` has rated, how many did `to` like? */
export function trackRecord(to: PlayPilotRating[], from: PlayPilotRating[]) {
  const picks = sharedTitles([to, from]).filter(s => s.scores[1] >= RECOMMEND_MIN)
  return { liked: picks.filter(s => s.scores[0] >= LIKED_MIN).length, total: picks.length }
}

/**
 * Estimates `to`'s score for a title from `from`'s score: a line fitted through the titles both
 * have rated (`fromLine`), moved by how far `to` usually lands from that line in the title's genres.
 * The added constants pull small samples towards "no effect". `error` is the typical squared miss.
 * Null when too few titles are shared.
 */
export function scorePredictor(to: PlayPilotRating[], from: PlayPilotRating[]) {
  const shared = sharedTitles([to, from])
  if (shared.length < MIN_SHARED) return null

  const meanTo = mean(shared.map(s => s.scores[0]))
  const meanFrom = mean(shared.map(s => s.scores[1]))
  const covariance = sum(shared.map(({ scores: [t, f] }) => (t - meanTo) * (f - meanFrom)))
  const varianceFrom = sum(shared.map(({ scores: [, f] }) => (f - meanFrom) ** 2))
  const varianceTo = mean(shared.map(({ scores: [t] }) => (t - meanTo) ** 2))
  const slope = covariance / (varianceFrom + 10)
  const fromLine = (score: number) => meanTo + slope * (score - meanFrom)

  const genres = new Map<string, { sum: number; count: number }>()
  for (const { title, scores: [t, f] } of shared) {
    for (const genre of title.genres) {
      const entry = genres.get(genre) ?? { sum: 0, count: 0 }
      entry.sum += t - fromLine(f)
      entry.count += 1
      genres.set(genre, entry)
    }
  }

  const predict = (title: PlayPilotRating, score: number) => {
    const shifts = title.genres.map(genre => {
      const entry = genres.get(genre)
      return entry ? entry.sum / (entry.count + 5) : 0
    })
    return fromLine(score) + (shifts.length > 0 ? mean(shifts) : 0)
  }
  const misses = sum(shared.map(({ title, scores: [t, f] }) => (t - predict(title, f)) ** 2))
  return { predict, fromLine, error: (misses + 5 * varianceTo) / (shared.length + 5) }
}

/**
 * Combines one estimate per person into one score, starting from `to`'s usual score. Each
 * estimate pulls harder the smaller its error, and estimates that agree reinforce each other.
 * A plain average would land too close to the usual score. One estimate comes back unchanged.
 */
function combineEstimates(estimates: { score: number; error: number }[], usual: number, variance: number): number {
  if (variance === 0) return usual
  const weights = estimates.map(e => Math.max(1 / e.error, 1 / variance))
  const pull = sum(estimates.map((e, i) => weights[i] * (e.score - usual)))
  return usual + pull / (1 / variance + sum(weights.map(w => w - 1 / variance)))
}

export interface Recommendation {
  title: PlayPilotRating
  /** One per person in `from`; null if they haven't rated it. */
  scores: (number | null)[]
  expected: number | null
}

/** Titles someone in `from` rated highly and `to` hasn't rated, best expected score first. */
export function recommend(to: PlayPilotRating[], from: PlayPilotRating[][]): Recommendation[] {
  const rated = new Set(to.map(r => r.id))
  const predictors = from.map(ratings => scorePredictor(to, ratings))
  const usual = to.length > 0 ? mean(to.map(r => r.score)) : 0
  const variance = to.length > 0 ? mean(to.map(r => (r.score - usual) ** 2)) : 0

  const byId = from.map(ratings => new Map(ratings.map(r => [r.id, r])))
  const candidates = new Map(from.flat().filter(r => r.score >= RECOMMEND_MIN && !rated.has(r.id)).map(r => [r.id, r]))

  return [...candidates.values()]
    .map(title => {
      const scores = byId.map(ratings => ratings.get(title.id)?.score ?? null)
      const estimates = predictors.flatMap((predictor, i) => {
        const score = scores[i]
        return predictor && score !== null ? [{ score: predictor.predict(title, score), error: predictor.error }] : []
      })
      const expected = estimates.length > 0 ? combineEstimates(estimates, usual, variance) : null
      return { title, scores, expected: expected === null ? null : Math.min(10, Math.max(1, expected)) }
    })
    .sort((x, y) =>
      (y.expected ?? 0) - (x.expected ?? 0) ||
      Math.max(...y.scores.map(s => s ?? 0)) - Math.max(...x.scores.map(s => s ?? 0)) ||
      x.title.title.localeCompare(y.title.title)
    )
}

/** From the sampled users, how many of the best predictors of each person are used. */
export const POOL_NEIGHBOURS = 50
/** Each person needs at least this many of their predictors to have rated a title. */
export const POOL_MIN_ESTIMATES = 2
/** How many estimates it takes to move halfway from someone's usual score to what the estimates say. */
const POOL_HALFWAY = 3

export interface GroupRecommendation {
  title: PlayPilotRating
  /** One per member. */
  expected: number[]
  /** The lowest of `expected`: the score the least keen member is expected to give. */
  least: number
  /** The mean of `expected`. */
  average: number
}

/**
 * Titles none of `members` has rated, from `pool`: ratings by other users. For each member, the
 * POOL_NEIGHBOURS pool users who predict them best each give an estimate, and the estimates are
 * averaged by how well each predicts. combineEstimates isn't used: it treats agreeing estimates as
 * independent evidence, which holds for a few friends but piles up far past 10 with fifty strangers.
 * Few estimates pull the result towards the member's usual score. Best `least` first, holding the
 * `limit` best by `least` and the `limit` best by `average`, so the list can be sorted by either.
 * `missing` lists members who share too few titles with every pool user to be predicted.
 */
export function recommendForGroup(members: PlayPilotRating[][], pool: PlayPilotRating[][], limit = 300) {
  const rated = new Set(members.flatMap(ratings => ratings.map(r => r.id)))
  const titles = new Map<string, PlayPilotRating>()
  const missing: number[] = []

  const perMember = members.map((ratings, m) => {
    const neighbours = pool
      .map(other => ({ other, predictor: scorePredictor(ratings, other) }))
      .filter(n => n.predictor !== null)
      .sort((x, y) => x.predictor!.error - y.predictor!.error)
      .slice(0, POOL_NEIGHBOURS)
    if (neighbours.length === 0) missing.push(m)

    const sums = new Map<string, { weight: number; total: number; count: number }>()
    for (const { other, predictor } of neighbours) {
      const weight = 1 / predictor!.error
      for (const title of other) {
        if (rated.has(title.id)) continue
        titles.set(title.id, title)
        const entry = sums.get(title.id) ?? { weight: 0, total: 0, count: 0 }
        entry.weight += weight
        entry.total += weight * predictor!.predict(title, title.score)
        entry.count += 1
        sums.set(title.id, entry)
      }
    }
    return { usual: ratings.length > 0 ? mean(ratings.map(r => r.score)) : NEUTRAL_SCORE, sums }
  })

  if (missing.length > 0 || members.length === 0) return { picks: [] as GroupRecommendation[], missing }

  const picks: GroupRecommendation[] = []
  for (const [id, title] of titles) {
    const expected: number[] = []
    for (const { usual, sums } of perMember) {
      const entry = sums.get(id)
      if (!entry || entry.count < POOL_MIN_ESTIMATES) break
      const pull = entry.count / (entry.count + POOL_HALFWAY)
      expected.push(Math.min(10, Math.max(1, usual + pull * (entry.total / entry.weight - usual))))
    }
    if (expected.length === members.length) picks.push({ title, expected, least: Math.min(...expected), average: mean(expected) })
  }
  picks.sort((x, y) => y.least - x.least || y.average - x.average || x.title.title.localeCompare(y.title.title))
  const topAverage = new Set([...picks].sort((x, y) => y.average - x.average).slice(0, limit))
  return { picks: picks.filter((p, i) => i < limit || topAverage.has(p)), missing }
}

/**
 * How much each person likes each genre, from their average and how many titles they've rated in it:
 * the more ratings, the further the score moves from neutral to the average. Null below
 * MIN_TITLES_PER_GENRE ratings. Widest gap first; genres only one person has enough ratings in come last.
 */
export function genreScores(people: PlayPilotRating[][]) {
  const genres = new Map<string, number[][]>()
  people.forEach((ratings, i) => {
    for (const { genres: names, score } of ratings) {
      for (const genre of names) {
        const scores = genres.get(genre) ?? people.map(() => [])
        scores[i].push(score)
        genres.set(genre, scores)
      }
    }
  })
  return [...genres]
    .map(([genre, scores]) => {
      const tastes = scores.map(s =>
        s.length >= MIN_TITLES_PER_GENRE
          ? { score: (sum(s) + GENRE_HALFWAY * NEUTRAL_SCORE) / (s.length + GENRE_HALFWAY), average: mean(s) }
          : null
      )
      const known = tastes.flatMap(t => (t ? [t.score] : []))
      return { genre, counts: scores.map(s => s.length), tastes, gap: known.length > 1 ? spread(known) : -1 }
    })
    .filter(g => g.tastes.some(Boolean))
    .sort((x, y) => y.gap - x.gap || x.genre.localeCompare(y.genre))
}
