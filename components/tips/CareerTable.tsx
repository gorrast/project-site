'use client'

import MedalBadge from '@/components/bluebaycup/MedalBadge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useT } from '@/lib/tips/i18n'
import type { CareerRow } from '@/lib/tips/types'

export function CareerTable({ rows }: { rows: CareerRow[] }) {
  const { t } = useT()
  if (rows.length === 0) return <p className="text-sm text-ink-3">{t('careerEmpty')}</p>
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <Table className="min-w-[480px]">
        <TableHeader>
          <TableRow>
            <TableHead className="w-full pl-5">{t('player')}</TableHead>
            <TableHead className="text-right">{t('appearances')}</TableHead>
            <TableHead>{t('medals')}</TableHead>
            <TableHead className="pr-5 text-right">{t('bestFinish')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.user_id}>
              <TableCell className="pl-5 font-medium">{r.display_name}</TableCell>
              <TableCell className="text-right font-mono text-[13px] text-ink-2 tabular-nums">{r.appearances}</TableCell>
              <TableCell>
                <div className="flex gap-3.5">
                  <MedalBadge type="gold" count={r.gold} />
                  <MedalBadge type="silver" count={r.silver} />
                  <MedalBadge type="bronze" count={r.bronze} />
                </div>
              </TableCell>
              <TableCell className="pr-5 text-right font-mono tabular-nums">{r.best_finish}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
