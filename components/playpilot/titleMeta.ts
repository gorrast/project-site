import type { PlayPilotRating } from './types'

export const TYPE_LABELS: Record<'movie' | 'series', string> = {
  movie: 'Film',
  series: 'TV',
}

export function titleMeta({ type, year, genres }: Pick<PlayPilotRating, 'type' | 'year' | 'genres'>): string {
  return [type && TYPE_LABELS[type], year, ...genres.slice(0, 3)].filter(Boolean).join(', ')
}
