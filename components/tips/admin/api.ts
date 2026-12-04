import type { BonusQuestion, Match, Team, Tournament } from '@/lib/tips/types'

export interface AdminData {
  tournament: Tournament
  locked: boolean
  joinCode: string | null
  teams: (Omit<Team, 'id'> & { team_id: number })[]
  matches: Match[]
  bonus: BonusQuestion[]
  picksTotal: number
  participants: { user_id: string; display_name: string; joined_at: string; picks: number; paid: boolean }[]
}

export const ADMIN = '/api/tips/admin'

/** Throws an Error whose message can be shown as is. */
export async function call<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`${ADMIN}/${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error("Couldn't reach the server. Check your connection and try again.")
  })
  if (res.ok) return res.json()
  const data = await res.json().catch(() => null)
  if (res.status === 401 || res.status === 403) throw new Error(data?.error ?? 'The session has expired. Reload the page and sign in again.')
  throw new Error(data?.error ?? (res.status === 422 ? 'The server rejected a value. Check what you entered.' : `The server answered ${res.status}.`))
}

export interface AdminTabProps {
  slug: string
  data: AdminData
  /** Resolves when the fresh data has arrived. */
  reload: () => Promise<void>
}
