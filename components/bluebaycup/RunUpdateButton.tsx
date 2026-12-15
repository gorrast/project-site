'use client'

import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSession } from '@/lib/tips/hooks'

/** Starts the BlueBayCup update workflow. Shown to god; the API checks the role (and two-step login) again. */
export function RunUpdateButton() {
  const session = useSession()
  const [state, setState] = useState<'idle' | 'busy' | 'started' | 'failed'>('idle')
  const roles: string[] = session?.user.app_metadata?.roles ?? []
  if (!roles.includes('god')) return null

  const run = async () => {
    setState('busy')
    try {
      const res = await fetch('/api/bluebaycup/admin/run-update', { method: 'POST' })
      setState(res.ok ? 'started' : 'failed')
    } catch {
      setState('failed')
    }
  }
  const label = { idle: 'Update data', busy: 'Starting…', started: 'Update started', failed: 'Update failed' }[state]
  return (
    <Button variant="outline" size="sm" onClick={run} disabled={state === 'busy' || state === 'started'} title="Runs the update now; new data shows in about a minute">
      <RefreshCw strokeWidth={1.75} className={state === 'busy' ? 'animate-spin' : undefined} />
      <span role="status">{label}</span>
    </Button>
  )
}
