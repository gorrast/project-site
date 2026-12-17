import type { PlayPilotRating } from './types'

export type TypeFilter = 'all' | 'movie' | 'series'

export const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'series', label: 'TV' },
]

export const filterByType = (ratings: PlayPilotRating[], type: TypeFilter) =>
  type === 'all' ? ratings : ratings.filter(r => r.type === type)

export const countByType = (ratings: PlayPilotRating[]): Record<TypeFilter, number> => ({
  all: ratings.length,
  movie: filterByType(ratings, 'movie').length,
  series: filterByType(ratings, 'series').length,
})
