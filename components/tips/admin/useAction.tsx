'use client'

import { useState } from 'react'

/** Runs one request at a time and keeps what to show next to its button. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)

  async function run(action: () => Promise<unknown>, done = 'Saved'): Promise<void> {
    setBusy(true)
    setStatus(null)
    try {
      await action()
      setStatus({ kind: 'success', text: done })
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const note = status && (
    <span role={status.kind === 'error' ? 'alert' : 'status'} className={`text-[13px] ${status.kind === 'error' ? 'text-neg' : 'text-pos'}`}>
      {status.text}
    </span>
  )
  return { busy, run, note }
}
