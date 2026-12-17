'use client'

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionHeading } from '@/components/SectionHeading'
import { LIKED_MIN, RECOMMEND_MIN, recommend, sharedTitles, trackRecord } from '@/lib/playpilot/compare'
import { titleMeta } from './titleMeta'
import type { PlayPilotRating } from './types'

const PAGE = 10
const ANY_SERVICE = 'any'

export interface Person {
  name: string
  ratings: PlayPilotRating[]
}

/** What one person rated highly and the other hasn't rated, in either direction. */
export default function Recommendations({ a, b }: { a: Person; b: Person }) {
  const [receiver, setReceiver] = useState<'a' | 'b'>('a')
  const [service, setService] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const [to, from] = receiver === 'a' ? [a, b] : [b, a]
  const { picks, record } = useMemo(() => ({
    picks: recommend(to.ratings, from.ratings),
    record: trackRecord(sharedTitles(to.ratings, from.ratings)),
  }), [to.ratings, from.ratings])

  const services = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { title } of picks) for (const s of title.streaming) counts.set(s, (counts.get(s) ?? 0) + 1)
    return [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
  }, [picks])
  // The chosen service can be missing after a switch of person or type.
  const activeService = service === ANY_SERVICE || services.some(([name]) => name === service) ? service : ''

  const listed = picks.filter(({ title }) =>
    activeService === '' || (activeService === ANY_SERVICE ? title.streaming.length > 0 : title.streaming.includes(activeService))
  )

  return (
    <>
      <SectionHeading
        title={`Recommended for ${to.name}`}
        caption={
          <>
            Titles {from.name} rated {RECOMMEND_MIN} or higher and {to.name} hasn&apos;t rated.
            {record.total > 0 &&
              ` Of ${from.name}'s high ratings that ${to.name} has also rated, ${to.name} gave ${record.liked} of ${record.total} a ${LIKED_MIN} or higher.`}
          </>
        }
      >
        <div className="flex max-w-full flex-wrap items-center gap-2.5">
          <Segmented
            label="Recommend for"
            options={[{ value: 'a', label: `For ${a.name}` }, { value: 'b', label: `For ${b.name}` }]}
            value={receiver}
            onChange={value => { setReceiver(value); setLimit(PAGE) }}
          />
          <NativeSelect
            aria-label="Streaming service"
            variant="pill"
            value={activeService}
            onChange={e => { setService(e.target.value); setLimit(PAGE) }}
            className="w-[210px]"
          >
            <option value="">Streaming or not</option>
            <option value={ANY_SERVICE}>On any service</option>
            {services.map(([name, count]) => (
              <option key={name} value={name}>{name} ({count})</option>
            ))}
          </NativeSelect>
        </div>
      </SectionHeading>

      {listed.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong px-6 py-8 text-center text-sm text-ink-3">
          {picks.length === 0
            ? `${to.name} has already rated everything ${from.name} gave ${RECOMMEND_MIN} or higher.`
            : 'None of these titles stream there. Pick another service.'}
        </p>
      ) : (
        <div className="rounded-2xl border border-line bg-surface">
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-28 text-right">Expected</TableHead>
                <TableHead>Title</TableHead>
                <TableHead className="text-right">{from.name}</TableHead>
                <TableHead>Streams in Sweden on</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listed.slice(0, limit).map(({ title, expected }) => (
                <TableRow key={title.id}>
                  <TableCell className="text-right font-mono text-xl font-medium text-accent-text tabular-nums">
                    {expected?.toFixed(1) ?? '–'}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="font-medium">{title.title}</div>
                    <div className="text-xs text-ink-3">{titleMeta(title)}</div>
                  </TableCell>
                  <TableCell className="text-right font-mono font-medium tabular-nums">{title.score}</TableCell>
                  <TableCell className="whitespace-normal text-ink-2">{title.streaming.join(', ') || '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <p className="max-w-[640px] text-xs text-ink-3">
          Expected is the score {to.name} would probably give, estimated from how both have rated the same titles and genres.
          It needs at least ten shared titles.
        </p>
        {listed.length > limit && (
          <Button variant="secondary" size="sm" onClick={() => setLimit(l => l + PAGE * 2)}>
            Show {Math.min(PAGE * 2, listed.length - limit)} more of {listed.length}
          </Button>
        )}
      </div>
    </>
  )
}
