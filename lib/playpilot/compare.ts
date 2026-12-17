import type { PlayPilotRating } from '@/components/playpilot/types'

/** Each person needs their own mark: add one in ScoreTrack.tsx before raising this. */
export const MAX_PEOPLE = 6
export const LIKED_MIN = 7
export const DISLIKED_MAX = 5
export const DISAGREE_GAP = 3
export const RECOMMEND_MIN = 8
/** Below this many shared titles, comparing two people's scores is mostly noise. */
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

export type Region = 'all' | 'liked' | 'disliked' | 'disagree'

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)
const mean = (values: number[]) => sum(values) / values.length
const spread = (scores: number[]) => Math.max(...scores) - Math.min(...scores)

export function sharedTitles(people: PlayPilotRating[][]): SharedTitle[] {
  const [first, ...rest] = people
  const others = rest.map(ratings => new Map(ratings.map(r => [r.id, r.score])))
  return first.flatMap(title => {
    const scores = [title.score, ...others.map(o => o.get(title.id))]
    return scores.every(score => score !== undefined) ? [{ title, scores }] : []
  })
}

export function inRegion(scores: number[], region: Region): boolean {
  switch (region) {
    case 'all': return true
    case 'liked': return Math.min(...scores) >= LIKED_MIN
    case 'disliked': return Math.max(...scores) <= DISLIKED_MAX
    case 'disagree': return spread(scores) >= DISAGREE_GAP
  }
}

/** Puts the titles that best show the region first. */
export function sortForRegion(shared: SharedTitle[], region: Region): SharedTitle[] {
  const rank = ({ scores }: SharedTitle) =>
    region === 'disagree' ? spread(scores) : region === 'disliked' ? -sum(scores) : sum(scores)
  return [...shared].sort((x, y) => rank(y) - rank(x) || x.title.title.localeCompare(y.title.title))
}

/** The share of titles where all scores are at most one point apart. Null without shared titles. */
export function agreement(shared: SharedTitle[]): number | null {
  if (shared.length === 0) return null
  return shared.filter(s => spread(s.scores) <= 1).length / shared.length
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
 * How each person uses the scale. `shares` is the part of their ratings at each score from 1 to 10.
 * `lift` is how far they score above the others' average on the same titles, so it doesn't depend on
 * who picks better films. Null when too few of their titles are rated by anyone else.
 */
export function ratingStyles(people: PlayPilotRating[][]) {
  const scoresById = new Map<string, number[]>()
  for (const r of people.flat()) {
    const scores = scoresById.get(r.id)
    if (scores) scores.push(r.score)
    else scoresById.set(r.id, [r.score])
  }
  return people.map(ratings => {
    const lifts = ratings.flatMap(r => {
      const scores = scoresById.get(r.id) ?? []
      return scores.length > 1 ? [r.score - (sum(scores) - r.score) / (scores.length - 1)] : []
    })
    return {
      count: ratings.length,
      average: ratings.length > 0 ? mean(ratings.map(r => r.score)) : null,
      shares: Array.from({ length: 10 }, (_, i) =>
        ratings.length > 0 ? ratings.filter(r => Math.round(r.score) === i + 1).length / ratings.length : 0
      ),
      lift: lifts.length >= MIN_SHARED ? mean(lifts) : null,
    }
  })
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
