import React from 'react'
import PlayPilot from '@/components/playpilot/PlayPilot'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? ''

export default async function PlayPilotPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  return <PlayPilot initialUser={first(params.user)} initialOther={first(params.with)} />
}
