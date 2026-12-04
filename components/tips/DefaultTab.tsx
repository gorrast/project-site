'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTournament } from './TournamentShell'

/** /tips/<slug> opens the predictions tab, which is called Matches once they are locked. */
export function DefaultTab() {
  const router = useRouter()
  const { tournament } = useTournament()
  useEffect(() => {
    router.replace(`/tips/${tournament.slug}/predictions`)
  }, [router, tournament.slug])
  return null
}
