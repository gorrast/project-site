import type { PlayPilotRating } from '@/components/playpilot/types'

export const LIKED_MIN = 7
export const DISLIKED_MAX = 5
export const DISAGREE_GAP = 3
export const RECOMMEND_MIN = 8
/** Below this many shared titles an expected score is mostly noise. */
export const MIN_SHARED_TO_PREDICT = 10
export const MIN_TITLES_PER_GENRE = 5

/** A title both people rated. `a` and `b` are the two people's scores. */
export interface SharedTitle {
  title: PlayPilotRating
  a: number
  b: number
}

export type Region = 'all' | 'liked' | 'disliked' | 'disagree'

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

export function sharedTitles(a: PlayPilotRating[], b: PlayPilotRating[]): SharedTitle[] {
  const bScores = new Map(b.map(r => [r.id, r.score]))
  return a.flatMap(title => {
    const score = bScores.get(title.id)
    return score === undefined ? [] : [{ title, a: title.score, b: score }]
  })
}

export function inRegion({ a, b }: { a: number; b: number }, region: Region): boolean {
  switch (region) {
    case 'all': return true
    case 'liked': return Math.min(a, b) >= LIKED_MIN
    case 'disliked': return Math.max(a, b) <= DISLIKED_MAX
    case 'disagree': return Math.abs(a - b) >= DISAGREE_GAP
  }
}

/** Puts the titles that best show the region first. */
export function sortForRegion(shared: SharedTitle[], region: Region): SharedTitle[] {
  const rank = (s: SharedTitle) =>
    region === 'disagree' ? Math.abs(s.a - s.b) : region === 'disliked' ? -(s.a + s.b) : s.a + s.b
  return [...shared].sort((x, y) => rank(y) - rank(x) || x.title.title.localeCompare(y.title.title))
}

/** `lean` is how much higher `a` scores the same titles than `b`. Null without shared titles. */
export function summarize(shared: SharedTitle[]) {
  if (shared.length === 0) return null
  return {
    withinOne: shared.filter(s => Math.abs(s.a - s.b) <= 1).length / shared.length,
    lean: mean(shared.map(s => s.a - s.b)),
  }
}

/** Of the titles `b` would recommend that `a` has rated, how many did `a` like? */
export function trackRecord(shared: SharedTitle[]) {
  const picks = shared.filter(s => s.b >= RECOMMEND_MIN)
  return { liked: picks.filter(s => s.a >= LIKED_MIN).length, total: picks.length }
}

/**
 * Estimates `a`'s score from `b`'s: a line fitted through the shared titles, moved by how
 * far `a` usually lands from that line in the title's genres. The added constants pull small
 * samples towards "no effect". Null when too few titles are shared.
 */
export function scorePredictor(shared: SharedTitle[]): ((title: PlayPilotRating) => number) | null {
  if (shared.length < MIN_SHARED_TO_PREDICT) return null

  const meanA = mean(shared.map(s => s.a))
  const meanB = mean(shared.map(s => s.b))
  const covariance = shared.reduce((sum, s) => sum + (s.a - meanA) * (s.b - meanB), 0)
  const variance = shared.reduce((sum, s) => sum + (s.b - meanB) ** 2, 0)
  const slope = covariance / (variance + 10)
  const fromLine = (score: number) => meanA + slope * (score - meanB)

  const genres = new Map<string, { sum: number; count: number }>()
  for (const s of shared) {
    for (const genre of s.title.genres) {
      const entry = genres.get(genre) ?? { sum: 0, count: 0 }
      entry.sum += s.a - fromLine(s.b)
      entry.count += 1
      genres.set(genre, entry)
    }
  }

  return title => {
    const shifts = title.genres.map(genre => {
      const entry = genres.get(genre)
      return entry ? entry.sum / (entry.count + 5) : 0
    })
    const score = fromLine(title.score) + (shifts.length > 0 ? mean(shifts) : 0)
    return Math.min(10, Math.max(1, score))
  }
}

export interface Recommendation {
  title: PlayPilotRating
  expected: number | null
}

/** Titles `b` rated highly and `a` hasn't rated, best expected score for `a` first. */
export function recommend(a: PlayPilotRating[], b: PlayPilotRating[]): Recommendation[] {
  const rated = new Set(a.map(r => r.id))
  const predict = scorePredictor(sharedTitles(a, b))
  return b
    .filter(r => r.score >= RECOMMEND_MIN && !rated.has(r.id))
    .map(title => ({ title, expected: predict?.(title) ?? null }))
    .sort((x, y) =>
      (y.expected ?? 0) - (x.expected ?? 0) ||
      y.title.score - x.title.score ||
      x.title.title.localeCompare(y.title.title)
    )
}

/** Average scores per genre over shared titles only, widest gap first. */
export function genreGaps(shared: SharedTitle[]) {
  const genres = new Map<string, SharedTitle[]>()
  for (const s of shared) {
    for (const genre of s.title.genres) {
      const titles = genres.get(genre)
      if (titles) titles.push(s)
      else genres.set(genre, [s])
    }
  }
  return [...genres]
    .filter(([, titles]) => titles.length >= MIN_TITLES_PER_GENRE)
    .map(([genre, titles]) => ({
      genre,
      count: titles.length,
      a: mean(titles.map(s => s.a)),
      b: mean(titles.map(s => s.b)),
    }))
    .sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b))
}
