'use client'

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSession } from '@/lib/tips/hooks'

type State = 'idle' | 'starting' | 'running' | 'started' | 'failed' | 'updated' | 'no_change'

const LABEL: Record<State, string> = {
  idle: 'Update data',
  starting: 'Starting…',
  running: 'Running…',
  started: 'Update started',
  failed: 'Update failed',
  updated: 'Updated',
  no_change: 'No new data',
}

/** Starts the BlueBayCup update workflow and follows the run to its result. Shown to god; the API
 *  checks the role (and two-step login) again. The run is forgotten on reload. */
export function RunUpdateButton() {
  const session = useSession()
  const [state, setState] = useState<State>('idle')
  const [run, setRun] = useState<{ id: number; url?: string } | null>(null)

  useEffect(() => {
    if (state !== 'running' || !run) return
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/bluebaycup/admin/run-update/${run.id}`)
        if (!res.ok) return // a missed check is retried on the next tick
        const { result, url } = await res.json()
        setRun({ id: run.id, url })
        if (result !== 'running') setState(result)
      } catch {}
    }, 5000)
    return () => clearInterval(timer)
  }, [state, run])

  const roles: string[] = session?.user.app_metadata?.roles ?? []
  if (!roles.includes('god')) return null

  const start = async () => {
    setState('starting')
    setRun(null)
    try {
      const res = await fetch('/api/bluebaycup/admin/run-update', { method: 'POST' })
      if (!res.ok) return setState('failed')
      const { runId } = await res.json()
      if (!runId) return setState('started') // GitHub gave no run id to follow
      setRun({ id: runId })
      setState('running')
    } catch {
      setState('failed')
    }
  }

  const busy = state === 'starting' || state === 'running'
  return (
    <div className="flex items-center gap-2">
      {run?.url && !busy && (
        <a href={run.url} target="_blank" rel="noreferrer" className="text-xs text-ink-3 underline hover:text-ink-2">
          Run log
        </a>
      )}
      <Button variant="outline" size="sm" onClick={start} disabled={busy} title="Runs the update now and reports what it found">
        <RefreshCw strokeWidth={1.75} className={busy ? 'animate-spin' : undefined} />
        <span role="status">{LABEL[state]}</span>
      </Button>
    </div>
  )
}
