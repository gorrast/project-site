'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { call, type AdminTabProps } from './api'
import { useAction } from './useAction'

export function ParticipantsTab({ slug, data, reload }: AdminTabProps) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const { busy, run, note } = useAction()
  const remove = (userId: string) =>
    run(async () => {
      await call(`${slug}/participants/${userId}`, 'DELETE')
      setConfirming(null)
      await reload()
    }, 'Removed')
  const setPaid = (userId: string, paid: boolean) =>
    run(async () => {
      await call(`${slug}/participants/${userId}/paid`, 'PUT', { paid })
      await reload()
    }, paid ? 'Marked as paid' : 'Marked as not paid')
  const paidCount = data.participants.filter(p => p.paid).length

  return (
    <>
      <div className="mb-4 flex min-h-5 items-center gap-4 text-sm text-ink-3">{data.participants.length} joined · {paidCount} paid {note}</div>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-full pl-5">Player</TableHead>
              <TableHead className="text-right">Picks</TableHead>
              <TableHead className="text-center">Paid</TableHead>
              <TableHead className="pr-5" aria-label="Actions" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.participants.map(p => (
              <TableRow key={p.user_id}>
                <TableCell className="pl-5 font-medium">{p.display_name}</TableCell>
                <TableCell className={`text-right font-mono tabular-nums ${p.picks === data.picksTotal ? 'text-ink' : 'text-ink-3'}`}>{p.picks}/{data.picksTotal}</TableCell>
                <TableCell className="text-center">
                  <input
                    type="checkbox"
                    className="size-4 cursor-pointer accent-(--accent) align-middle"
                    aria-label={`${p.display_name} has paid`}
                    checked={p.paid}
                    disabled={busy}
                    onChange={e => setPaid(p.user_id, e.target.checked)}
                  />
                </TableCell>
                <TableCell className="pr-5 text-right">
                  {confirming === p.user_id ? (
                    <span className="inline-flex items-center gap-2">
                      <Button variant="secondary" size="xs" disabled={busy} onClick={() => remove(p.user_id)}>Remove player and picks</Button>
                      <Button variant="ghost" size="xs" onClick={() => setConfirming(null)}>Cancel</Button>
                    </span>
                  ) : (
                    <Button variant="ghost" size="xs" disabled={data.tournament.status === 'archived'} onClick={() => setConfirming(p.user_id)}>Remove</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="mt-4 text-[13px] text-ink-3">Removing someone recalculates everyone’s points. They can join again with the code until predictions lock, so change the code too if they should stay out. Paid is only a note for you: the money is handled outside the site.</p>
    </>
  )
}
