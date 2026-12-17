'use client'

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionHeading } from '@/components/SectionHeading'
import { MIN_SHARED, RECOMMEND_MIN, recommend, scorePredictor, trackRecord } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { joinNames } from './joinNames'
import { MarkRow, ScoreCells } from './ScoreTrack'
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
  const givers = joinNames(from.map(p => p.name), 'or')

  return (
    <>
      <SectionHeading
        title={`Recommended for ${to.name}`}
        info={
          <>
            <p>Titles {givers} rated {RECOMMEND_MIN} or higher and {to.name} hasn&apos;t rated.</p>
            <p>The expected score estimates what {to.name} would give, from the titles they have in common:</p>
            <ul className="flex list-disc flex-col gap-1.5 pl-4">
              {sources.map(({ name, fromLine, record }) => (
                <li key={name}>
                  {fromLine
                    ? `When ${name} gives an 8, ${to.name} gives ${fromLine(8).toFixed(1)} on average.`
                    : `${name} and ${to.name} share fewer than ${MIN_SHARED} titles, so ${name}'s scores aren't used.`}
                  {record.total > 0 && ` ${to.name} liked ${record.liked} of the ${record.total} shared titles ${name} gave ${RECOMMEND_MIN} or higher.`}
                </li>
              ))}
            </ul>
            <p>
              Genres {to.name} usually scores higher or lower then move it up or down.
              {from.length > 1 && ` When several people have rated a title, those who predict ${to.name} best count most.`}
            </p>
          </>
        }
      >
        <div className="flex max-w-full flex-wrap items-center gap-2.5 max-md:grid max-md:w-full max-md:grid-cols-2">
          {!to.numbered && (
            <Segmented
              label="Recommend for"
              className="max-md:hidden"
              options={people.map((p, i) => ({ value: String(i), label: `For ${p.name}` }))}
              value={String(receiver)}
              onChange={value => { setReceiver(Number(value)); setLimit(PAGE) }}
            />
          )}
          <NativeSelect
            aria-label="Recommend for"
            variant="pill"
            value={receiver}
            onChange={e => { setReceiver(Number(e.target.value)); setLimit(PAGE) }}
            className={cn('md:w-[210px]', !to.numbered && 'md:hidden')}
          >
            {people.map((p, i) => <option key={p.index} value={i}>For {p.name}</option>)}
          </NativeSelect>
          <NativeSelect
            aria-label="Streaming service"
            variant="pill"
            value={activeService}
            onChange={e => { setService(e.target.value); setLimit(PAGE) }}
            className="md:w-[210px]"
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
          {/* Below lg the table would scroll sideways, so each title becomes a block with everything in view. */}
          <div aria-hidden className="border-b border-line px-4 py-2.5 font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase sm:px-5 lg:hidden">Expected score</div>
          <ul className="lg:hidden">
            {listed.slice(0, limit).map(({ title, scores, expected }) => (
              <li key={title.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3.5 border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
                <span className="font-mono text-xl leading-6 font-medium text-accent-text tabular-nums">
                  <span className="sr-only">Expected </span>{expected?.toFixed(1) ?? '–'}
                </span>
                <div className="min-w-0">
                  <div className="text-sm leading-6 font-medium">{title.title}</div>
                  <div className="truncate text-xs text-ink-3">{titleMeta(title)}</div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-2">
                    {from.map((p, i) => scores[i] !== null && (
                      <span key={p.index} className="inline-flex max-w-full gap-1">
                        <span className="truncate">{p.name}</span>
                        <span className="font-mono font-medium text-ink tabular-nums">{scores[i]}</span>
                      </span>
                    ))}
                  </div>
                  {title.streaming.length > 0 && <div className="mt-1 text-xs text-ink-2">On {title.streaming.join(', ')}</div>}
                </div>
              </li>
            ))}
          </ul>
          <div className="max-lg:hidden">
            <Table className={from.length > 1 ? 'min-w-[860px]' : 'min-w-[640px]'}>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28 text-right">Expected</TableHead>
                  <TableHead>Title</TableHead>
                  {to.numbered ? <TableHead><MarkRow people={from} /></TableHead> : from.map(p => (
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
                    {to.numbered ? <TableCell><ScoreCells people={from} scores={scores} /></TableCell> : from.map((p, i) => (
                      <TableCell key={p.index} className="text-right font-mono font-medium tabular-nums">{scores[i] ?? '–'}</TableCell>
                    ))}
                    <TableCell className="whitespace-normal text-ink-2">{title.streaming.join(', ') || '–'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {listed.length > limit && (
        <Button variant="secondary" size="sm" className="mt-4 max-md:w-full" onClick={() => setLimit(l => l + PAGE * 2)}>
          Show {Math.min(PAGE * 2, listed.length - limit)} more of {listed.length}
        </Button>
      )}
    </>
  )
}
