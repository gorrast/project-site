import React from 'react'
import PlayPilot from '@/components/playpilot/PlayPilot'
import { MAX_PEOPLE } from '@/lib/playpilot/compare'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export default async function PlayPilotPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const usernames = [params.user, params.with].flat().filter(name => name !== undefined)
  return <PlayPilot linkedUsernames={usernames.slice(0, MAX_PEOPLE)} />
}
