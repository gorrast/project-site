'use client'

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionHeading } from '@/components/SectionHeading'
import { LIKED_MIN, MIN_SHARED, RECOMMEND_MIN, recommend, scorePredictor, trackRecord } from '@/lib/playpilot/compare'
import { joinNames } from './joinNames'
import { titleMeta } from './titleMeta'
import type { Person } from './types'

const PAGE = 10
const ANY_SERVICE = 'any'

/** What the others rated highly and one person hasn't rated, for any of the people compared. */
export default function Recommendations({ people }: { people: Person[] }) {
  const [receiver, setReceiver] = useState(0)
  const [service, setService] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const { to, from, picks, sources } = useMemo(() => {
    const to = people[receiver]
    const from = people.filter(p => p !== to)
    return {
      to,
      from,
      picks: recommend(to.ratings, from.map(p => p.ratings)),
      sources: from.map(p => ({
        name: p.name,
        record: trackRecord(to.ratings, p.ratings),
        fromLine: scorePredictor(to.ratings, p.ratings)?.fromLine,
      })),
    }
  }, [people, receiver])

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
  const records = sources.filter(s => s.record.total > 0).map(s => `${s.record.liked} of ${s.record.total} from ${s.name}`)
  const givers = joinNames(from.map(p => p.name), 'or')

  return (
    <>
      <SectionHeading
        title={`Recommended for ${to.name}`}
        caption={
          <>
            Titles {givers} rated {RECOMMEND_MIN} or higher and {to.name} hasn&apos;t rated.
            {records.length > 0 &&
              ` Of such high ratings on titles ${to.name} has also rated, ${to.name} gave a ${LIKED_MIN} or higher to ${joinNames(records)}.`}
          </>
        }
      >
        <div className="flex max-w-full flex-wrap items-center gap-2.5">
          {to.numbered ? (
            <NativeSelect
              aria-label="Recommend for"
              variant="pill"
              value={receiver}
              onChange={e => { setReceiver(Number(e.target.value)); setLimit(PAGE) }}
              className="w-[210px]"
            >
              {people.map((p, i) => <option key={p.index} value={i}>For {p.name}</option>)}
            </NativeSelect>
          ) : (
            <Segmented
              label="Recommend for"
              options={people.map((p, i) => ({ value: String(i), label: `For ${p.name}` }))}
              value={String(receiver)}
              onChange={value => { setReceiver(Number(value)); setLimit(PAGE) }}
            />
          )}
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
            ? `${to.name} has already rated everything ${givers} gave ${RECOMMEND_MIN} or higher.`
            : 'None of these titles stream there. Pick another service.'}
        </p>
      ) : (
        <div className="rounded-2xl border border-line bg-surface">
          <Table className={to.numbered ? 'min-w-[1280px]' : from.length > 1 ? 'min-w-[860px]' : 'min-w-[640px]'}>
            <TableHeader>
              <TableRow>
                <TableHead className="w-28 text-right">Expected</TableHead>
                <TableHead>Title</TableHead>
                {from.map(p => (
                  <TableHead key={p.index} className="text-right">
                    <span title={p.name} className="inline-block max-w-[130px] truncate align-middle">{p.name}</span>
                  </TableHead>
                ))}
                <TableHead>Streams in Sweden on</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listed.slice(0, limit).map(({ title, scores, expected }) => (
                <TableRow key={title.id}>
                  <TableCell className="text-right font-mono text-xl font-medium text-accent-text tabular-nums">
                    {expected?.toFixed(1) ?? '–'}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="font-medium">{title.title}</div>
                    <div className="text-xs text-ink-3">{titleMeta(title)}</div>
                  </TableCell>
                  {from.map((p, i) => (
                    <TableCell key={p.index} className="text-right font-mono font-medium tabular-nums">{scores[i] ?? '–'}</TableCell>
                  ))}
                  <TableCell className="whitespace-normal text-ink-2">{title.streaming.join(', ') || '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <details className="max-w-[640px] text-sm leading-relaxed text-ink-2">
          <summary className="cursor-pointer text-[13px] font-medium text-ink">How the expected score works</summary>
          <p className="mt-2">It estimates what {to.name} would give a title, from titles they have in common:</p>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
            {sources.map(({ name, fromLine }) => (
              <li key={name}>
                {fromLine
                  ? `When ${name} gives a 10, ${to.name} gives ${fromLine(10).toFixed(1)} on average. For an 8 it's ${fromLine(8).toFixed(1)}.`
                  : `${name} and ${to.name} share fewer than ${MIN_SHARED} titles, so ${name}'s scores aren't used.`}
              </li>
            ))}
            <li>The title&apos;s genres then move it up or down, if {to.name} usually scores those genres higher or lower than that.</li>
            {from.length > 1 && (
              <li>When several people have rated the title, their estimates are combined. Those who predict {to.name} best count most.</li>
            )}
          </ul>
        </details>
        {listed.length > limit && (
          <Button variant="secondary" size="sm" onClick={() => setLimit(l => l + PAGE * 2)}>
            Show {Math.min(PAGE * 2, listed.length - limit)} more of {listed.length}
          </Button>
        )}
      </div>
    </>
  )
}
