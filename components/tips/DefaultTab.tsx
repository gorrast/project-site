'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTournament } from './TournamentShell'

/** /tips/<slug> shows the predictions while they are open and the leaderboard after that. */
export function DefaultTab() {
  const router = useRouter()
  const { tournament, locked } = useTournament()
  useEffect(() => {
    router.replace(`/tips/${tournament.slug}/${locked ? 'leaderboard' : 'predictions'}`)
  }, [router, tournament.slug, locked])
  return null
}
