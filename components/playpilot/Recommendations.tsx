'use client'

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionHeading } from '@/components/SectionHeading'
import { MIN_SHARED, POOL_NEIGHBOURS, RECOMMEND_MIN, recommend, scorePredictor, trackRecord } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { joinNames } from './joinNames'
import { MarkRow, ScoreCells } from './ScoreTrack'
import { TYPE_LABELS, titleMeta } from './titleMeta'
import type { TypeFilter } from './typeFilter'
import type { EveryoneMember, EveryoneResponse, Person, TitleInfo } from './types'

const PAGE = 10
const ANY_SERVICE = 'any'
/** The receiver value for the whole group. */
const EVERYONE = -1

type Filters = { type: string; genre: string; service: string }

const matchesType = (title: TitleInfo, type: string) => type === '' || title.type === type
const matchesGenre = (title: TitleInfo, genre: string) => genre === '' || title.genres.includes(genre)
const matchesService = (title: TitleInfo, service: string) =>
  service === '' || (service === ANY_SERVICE ? title.streaming.length > 0 : title.streaming.includes(service))

/** How many titles have each value, most first. */
function tally(values: string[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
}

/** What the list for everyone can be sorted by: the least keen person's expected score, or the group's mean. */
type GroupSort = 'least' | 'average'
const GROUP_SORTS: { value: GroupSort; label: string }[] = [
  { value: 'least', label: 'Lowest' },
  { value: 'average', label: 'Average' },
]

/** One row of the list: the big number, then one cell per column person. */
interface Row {
  title: TitleInfo
  expected: number | null
  /** Only for everyone. `expected` is the one sorted by. */
  group?: Record<GroupSort, number>
  cells: (number | null)[]
}

type EveryoneResult = { key: string } & ({ data: EveryoneResponse } | { error: string })

/** Asks the server for titles the whole group should like, once per group. Null while loading. */
function useEveryone(members: EveryoneMember[], enabled: boolean): EveryoneResult | null {
  const key = members.map(m => `${m.uuid}:${m.ratings.length}`).join(',')
  const [result, setResult] = useState<EveryoneResult | null>(null)

  useEffect(() => {
    if (!enabled || result?.key === key) return
    const abort = new AbortController()
    fetch('/api/playpilot/everyone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ members }),
      signal: abort.signal,
    })
      .then(async res => {
        const body = await res.json()
        setResult(res.ok ? { key, data: body } : { key, error: body.error ?? `Request failed (${res.status})` })
      })
      .catch(error => {
        if (!abort.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : 'Request failed' })
      })
    return () => abort.abort()
  }, [enabled, key, members, result?.key])

  return result?.key === key ? result : null
}

/**
 * What the others rated highly and one person hasn't rated, for any of the people compared.
 * Or, for everyone, titles nobody has rated, predicted from sampled PlayPilot users.
 */
export default function Recommendations({ people, everyone, pageType }: {
  people: Person[]
  /** Everyone's ratings without the page's type filter, so predictions use all of them. */
  everyone: EveryoneMember[]
  pageType: TypeFilter
}) {
  const [receiver, setReceiver] = useState(0)
  const [type, setType] = useState('')
  const [genre, setGenre] = useState('')
  const [service, setService] = useState('')
  const [sort, setSort] = useState<GroupSort>('least')
  const [limit, setLimit] = useState(PAGE)

  const forEveryone = receiver === EVERYONE
  const group = useEveryone(everyone, forEveryone)

  const single = useMemo(() => {
    if (forEveryone) return null
    const to = people[receiver]
    const from = people.filter(p => p !== to)
    return {
      to,
      from,
      rows: recommend(to.ratings, from.map(p => p.ratings)).map(({ title, scores, expected }): Row => ({ title, expected, cells: scores })),
      sources: from.map(p => ({
        name: p.name,
        record: trackRecord(to.ratings, p.ratings),
        fromLine: scorePredictor(to.ratings, p.ratings)?.fromLine,
      })),
    }
  }, [people, receiver, forEveryone])

  const otherSort = sort === 'least' ? 'average' : 'least'
  const groupRows = useMemo(
    () =>
      group && 'data' in group
        ? group.data.picks
          .filter(p => pageType === 'all' || p.title.type === pageType)
          .map(({ title, expected, least, average }): Row => ({ title, expected: sort === 'least' ? least : average, group: { least, average }, cells: expected }))
          // Ties go by the other score.
          .sort((x, y) => y.group![sort] - x.group![sort] || y.group![otherSort] - x.group![otherSort])
        : [],
    [group, pageType, sort, otherSort]
  )
  const rows = single ? single.rows : groupRows
  // The people with a column: those recommending, or everyone with their own expected score.
  const columns = single ? single.from : people
  const digits = single ? 0 : 1

  // Each filter's counts take the other two filters into account, so a count is what picking it would list.
  const { types, genres, services, active } = useMemo(() => {
    const titles = rows.map(r => r.title)
    const others = (skip: keyof Filters, f: Filters) =>
      titles.filter(t =>
        (skip === 'type' || matchesType(t, f.type)) &&
        (skip === 'genre' || matchesGenre(t, f.genre)) &&
        (skip === 'service' || matchesService(t, f.service))
      )
    // A chosen value can be missing after a switch of person or the page's type, so it falls back to all.
    const keep = (value: string, options: [string, number][]) => (options.some(([name]) => name === value) ? value : '')
    const f: Filters = { type, genre, service }
    const types = tally(others('type', f).flatMap(t => (t.type ? [t.type] : [])))
    f.type = keep(type, types)
    const genres = tally(others('genre', f).flatMap(t => t.genres))
    f.genre = keep(genre, genres)
    const services = tally(others('service', f).flatMap(t => t.streaming))
    f.service = service === ANY_SERVICE ? service : keep(service, services)
    return { types, genres, services, active: f }
  }, [rows, type, genre, service])

  const listed = rows.filter(({ title }) =>
    matchesType(title, active.type) && matchesGenre(title, active.genre) && matchesService(title, active.service)
  )
  const numbered = people[0]?.numbered ?? false
  const choose = (value: number) => { setReceiver(value); setLimit(PAGE) }
  const sortBy = (value: GroupSort) => { setSort(value); setLimit(PAGE) }

  const groupMissing = group && 'data' in group ? group.data.missing.map(i => people[i].name) : []
  const empty = single
    ? single.rows.length === 0 && `${single.to.name} has already rated everything ${joinNames(single.from.map(p => p.name), 'or')} gave ${RECOMMEND_MIN} or higher.`
    : !group
      ? 'Finding titles for everyone…'
      : 'error' in group
        ? `Couldn't load recommendations for everyone: ${group.error}`
        : groupMissing.length > 0
          ? `${joinNames(groupMissing)} ${groupMissing.length === 1 ? 'shares' : 'share'} too few rated titles with the sampled PlayPilot users to predict.`
          : rows.length === 0 && (group.data.picks.length > 0
            ? `None of them are ${pageType === 'movie' ? 'movies' : 'TV'}. Switch the type at the top of the page.`
            : 'No title is predicted for everyone yet. Rate more titles, or try fewer people.')

  return (
    <>
      <SectionHeading
        title={single ? `Recommended for ${single.to.name}` : 'Recommended for everyone'}
        info={single ? (
          <>
            <p>Titles {joinNames(single.from.map(p => p.name), 'or')} rated {RECOMMEND_MIN} or higher and {single.to.name} hasn&apos;t rated.</p>
            <p>The expected score estimates what {single.to.name} would give, from the titles they have in common:</p>
            <ul className="flex list-disc flex-col gap-1.5 pl-4">
              {single.sources.map(({ name, fromLine, record }) => (
                <li key={name}>
                  {fromLine
                    ? `When ${name} gives an 8, ${single.to.name} gives ${fromLine(8).toFixed(1)} on average.`
                    : `${name} and ${single.to.name} share fewer than ${MIN_SHARED} titles, so ${name}'s scores aren't used.`}
                  {record.total > 0 && ` ${single.to.name} liked ${record.liked} of the ${record.total} shared titles ${name} gave ${RECOMMEND_MIN} or higher.`}
                </li>
              ))}
            </ul>
            <p>
              Genres {single.to.name} usually scores higher or lower then move it up or down.
              {single.from.length > 1 && ` When several people have rated a title, those who predict ${single.to.name} best count most.`}
            </p>
          </>
        ) : (
          <>
            <p>Titles none of {joinNames(people.map(p => p.name))} have rated.</p>
            <p>
              Each person&apos;s expected score comes from the {POOL_NEIGHBOURS} PlayPilot users, out of
              {group && 'data' in group ? ` ${group.data.poolSize}` : ''} sampled ones, whose scores best predict theirs,
              in the same way as for one person. A title few of them have rated stays close to the person&apos;s usual score.
            </p>
            <p>Sort by the lowest of those scores to start with what the least keen person should still like, or by the average to start with what the group should like most overall.</p>
          </>
        )}
      >
        <div className="flex max-w-full flex-wrap items-center gap-2.5 max-md:grid max-md:w-full max-md:grid-cols-2">
          {!numbered && (
            <Segmented
              label="Recommend for"
              className="max-md:hidden"
              options={[
                ...people.map((p, i) => ({ value: String(i), label: `For ${p.name}` })),
                { value: String(EVERYONE), label: 'For everyone' },
              ]}
              value={String(receiver)}
              onChange={value => choose(Number(value))}
            />
          )}
          <NativeSelect
            aria-label="Recommend for"
            variant="pill"
            value={receiver}
            onChange={e => choose(Number(e.target.value))}
            className={cn('md:w-[210px]', !numbered && 'md:hidden')}
          >
            {people.map((p, i) => <option key={p.index} value={i}>For {p.name}</option>)}
            <option value={EVERYONE}>For everyone</option>
          </NativeSelect>
          <NativeSelect
            aria-label="Movie or TV"
            variant="pill"
            value={active.type}
            onChange={e => { setType(e.target.value); setLimit(PAGE) }}
            className="md:w-[160px]"
          >
            <option value="">Movies and TV</option>
            {types.map(([value, count]) => (
              <option key={value} value={value}>{value === 'movie' ? 'Movies' : TYPE_LABELS[value as 'series']} ({count})</option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Genre"
            variant="pill"
            value={active.genre}
            onChange={e => { setGenre(e.target.value); setLimit(PAGE) }}
            className="md:w-[180px]"
          >
            <option value="">All genres</option>
            {genres.map(([name, count]) => (
              <option key={name} value={name}>{name} ({count})</option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Streaming service"
            variant="pill"
            value={active.service}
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
        <p role="status" className="rounded-2xl border border-dashed border-line-strong px-6 py-8 text-center text-sm text-ink-3">
          {empty || 'No titles match these filters. Try fewer.'}
        </p>
      ) : (
        <div className="rounded-2xl border border-line bg-surface">
          {/* Below lg the table would scroll sideways, so each title becomes a block with everything in view. */}
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 sm:px-5 lg:hidden">
            <span aria-hidden className="font-mono text-[11px] tracking-[0.06em] text-ink-3 uppercase">Expected score</span>
            {!single && <Segmented label="Sort by expected score" size="sm" options={GROUP_SORTS} value={sort} onChange={sortBy} />}
          </div>
          <ul className="lg:hidden">
            {listed.slice(0, limit).map(({ title, cells, expected, group }) => (
              <li key={title.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3.5 border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
                <span className="font-mono text-xl leading-6 font-medium text-accent-text tabular-nums">
                  <span className="sr-only">{single ? 'Expected ' : sort === 'least' ? 'Lowest expected ' : 'Average expected '}</span>{expected?.toFixed(1) ?? '–'}
                </span>
                <div className="min-w-0">
                  <div className="text-sm leading-6 font-medium">{title.title}</div>
                  <div className="truncate text-xs text-ink-3">{titleMeta(title)}</div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-2">
                    {group && (
                      <span className="inline-flex gap-1 text-ink-3">
                        {otherSort === 'least' ? 'Lowest' : 'Average'}
                        <span className="font-mono font-medium tabular-nums">{group[otherSort].toFixed(1)}</span>
                      </span>
                    )}
                    {columns.map((p, i) => cells[i] !== null && (
                      <span key={p.index} className="inline-flex max-w-full gap-1">
                        <span className="truncate">{p.name}</span>
                        <span className="font-mono font-medium text-ink tabular-nums">{cells[i]!.toFixed(digits)}</span>
                      </span>
                    ))}
                  </div>
                  {title.streaming.length > 0 && <div className="mt-1 text-xs text-ink-2">On {title.streaming.join(', ')}</div>}
                </div>
              </li>
            ))}
          </ul>
          <div className="max-lg:hidden">
            <Table className={columns.length > 1 ? 'min-w-[860px]' : 'min-w-[640px]'}>
              <TableHeader>
                <TableRow>
                  {single ? <TableHead className="w-28 text-right">Expected</TableHead> : GROUP_SORTS.map(({ value, label }) => (
                    <TableHead key={value} aria-sort={sort === value ? 'descending' : undefined} className="w-28 text-right">
                      <button
                        type="button"
                        onClick={() => sortBy(value)}
                        className={cn('cursor-pointer uppercase hover:text-ink', sort === value ? 'text-ink' : 'text-ink-3')}
                      >
                        {label}{sort === value && ' ↓'}
                      </button>
                    </TableHead>
                  ))}
                  <TableHead>Title</TableHead>
                  {numbered ? <TableHead><MarkRow people={columns} /></TableHead> : columns.map(p => (
                    <TableHead key={p.index} className="text-right">
                      <span title={p.name} className="inline-block max-w-[130px] truncate align-middle">{p.name}</span>
                    </TableHead>
                  ))}
                  <TableHead>Streams in Sweden on</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listed.slice(0, limit).map(({ title, cells, expected, group }) => (
                  <TableRow key={title.id}>
                    {(group ? GROUP_SORTS.map(({ value }) => ({ value, score: group[value] })) : [{ value: sort, score: expected }]).map(({ value, score }) => (
                      <TableCell key={value} className={cn('text-right font-mono text-xl font-medium tabular-nums', value === sort ? 'text-accent-text' : 'text-ink-3')}>
                        {score?.toFixed(1) ?? '–'}
                      </TableCell>
                    ))}
                    <TableCell className="whitespace-normal">
                      <div className="font-medium">{title.title}</div>
                      <div className="text-xs text-ink-3">{titleMeta(title)}</div>
                    </TableCell>
                    {numbered ? <TableCell><ScoreCells people={columns} scores={cells} digits={digits} /></TableCell> : columns.map((p, i) => (
                      <TableCell key={p.index} className="text-right font-mono font-medium tabular-nums">{cells[i]?.toFixed(digits) ?? '–'}</TableCell>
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
