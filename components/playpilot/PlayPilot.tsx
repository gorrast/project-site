'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Comparison from './Comparison'
import LoadStatus, { type Lookup } from './LoadStatus'
import RatingsHistogram from './RatingsHistogram'
import TitleList from './TitleList'
import { countByType, filterByType, TYPE_FILTERS, type TypeFilter } from './typeFilter'
import { loadProfile } from '@/lib/playpilot/loadProfile'
import { Plus, X } from 'lucide-react'
import { MAX_PEOPLE } from '@/lib/playpilot/compare'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { RevealHeading, RevealSection } from '@/components/ui/Motion'
import { SectionHeading } from '@/components/SectionHeading'

const normalize = (username: string) => username.toLowerCase().replace(/\s+/g, '')

export default function PlayPilot({ linkedUsernames }: { linkedUsernames: string[] }) {
  const [usernames, setUsernames] = useState(linkedUsernames.length > 0 ? linkedUsernames : [''])
  const entered = usernames.map(normalize).filter(Boolean)
  const [lookups, setLookups] = useState<Lookup[]>([])
  const [error, setError] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [selectedRating, setSelectedRating] = useState<number | null>(null)
  const request = useRef<AbortController | null>(null)

  const loading = lookups.some(l => l.status === 'loading')

  const fetchProfile = useCallback(async (name: string, signal: AbortSignal) => {
    const update = (lookup: Lookup) => {
      if (!signal.aborted) setLookups(list => list.map(l => (l.username === name ? lookup : l)))
    }
    try {
      const profile = await loadProfile(name, {
        signal,
        onRetry: retry => update({ username: name, status: 'loading', retry }),
      })
      update({ username: name, status: 'done', profile, held: true })
    } catch (err) {
      update({ username: name, status: 'failed', error: err instanceof Error ? err.message : 'The ratings could not be fetched' })
    }
  }, [])

  /** Profiles in `reuse` are kept, so PlayPilot isn't asked for the same person again. */
  const load = useCallback((names: string[], reuse: Lookup[] = []) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller

    setError(null)
    setTypeFilter('all')
    setSelectedRating(null)
    setLookups(names.map(name => reuse.find(l => l.username === name) ?? { username: name, status: 'loading' }))
    for (const name of names) {
      if (!reuse.some(l => l.username === name)) fetchProfile(name, controller.signal)
    }
  }, [fetchProfile])

  // A shared link carries the usernames, so it loads without a click.
  useEffect(() => {
    const names = [...new Set(linkedUsernames.map(normalize).filter(Boolean))]
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts the request the link asks for
    if (names.length > 0) load(names)
    return () => request.current?.abort()
  }, [linkedUsernames, load])

  function handleSubmit() {
    if (entered.length === 0) return
    const repeated = entered.find((name, i) => entered.indexOf(name) !== i)
    if (repeated) {
      setError(`${repeated} is entered more than once. Change or remove one of them.`)
      return
    }
    const params = new URLSearchParams(entered.map((name, i) => [i === 0 ? 'user' : 'with', name]))
    window.history.replaceState(null, '', `?${params}`)

    const done = lookups.filter(l => l.status === 'done')
    const reuse = done.filter(l => entered.includes(l.username))
    // Asking for the same people again means they want fresh ratings.
    if (reuse.length === entered.length) return load(entered)
    // Adding someone leaves the current results up; swapping someone out would show a half comparison.
    const held = reuse.length < done.length
    load(entered, reuse.map(l => ({ ...l, held })))
  }

  function handleRetry(name: string) {
    if (!request.current) return
    setLookups(list => list.map(l =>
      l.username === name ? { username: name, status: 'loading' } : l.status === 'done' && !loading ? { ...l, held: false } : l
    ))
    fetchProfile(name, request.current.signal)
  }

  // Finished profiles appear together once nothing is loading, so the page doesn't rebuild for each one.
  const profiles = useMemo(
    () => lookups.flatMap(l => (l.status === 'done' && !(loading && l.held) ? [l.profile] : [])),
    [lookups, loading]
  )
  const data = profiles.length === 1 ? profiles[0] : null

  const typeFiltered = useMemo(() => filterByType(data?.ratings ?? [], typeFilter), [data, typeFilter])

  const displayedRatings = useMemo(() => {
    if (selectedRating === null) return typeFiltered
    return typeFiltered.filter(r => Math.round(r.score) === selectedRating)
  }, [typeFiltered, selectedRating])

  const typeCounts = useMemo(() => countByType(data?.ratings ?? []), [data])

  function handleSelectRating(score: number) {
    setSelectedRating(prev => (prev === score ? null : score))
  }

  function handleTypeFilterChange(value: TypeFilter) {
    setTypeFilter(value)
    setSelectedRating(null)
  }

  return (
    <div className="mx-auto max-w-[1200px] px-[clamp(16px,5vw,40px)] pb-[120px]">
      <section className="flex flex-col gap-3.5 pt-[clamp(40px,8vw,72px)] pb-12">
        <div className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">Early prototype · Film &amp; TV</div>
        <RevealHeading as="h1" className="text-[clamp(40px,9vw,60px)] leading-none font-semibold tracking-[-0.035em]">
          PlayPilot Compare
        </RevealHeading>
        <p className="max-w-[640px] text-lg leading-relaxed text-pretty text-ink-2">
          See how a PlayPilot user rates films and series. Add others to find what you all like, where you disagree, how you each rate, and what each should watch next.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={e => { e.preventDefault(); handleSubmit() }}
        >
          {usernames.map((name, i) => (
            <div key={i} className="flex w-full flex-col gap-1.5 sm:w-[260px]">
              <label htmlFor={`playpilot-username-${i}`} className="text-[13px] font-medium">
                {i === 0 ? 'PlayPilot username' : 'Compare with'}
              </label>
              <div className="relative">
                <Input
                  id={`playpilot-username-${i}`}
                  type="text"
                  value={name}
                  onChange={e => setUsernames(names => names.map((n, j) => (j === i ? e.target.value : n)))}
                  autoComplete="off"
                  // Only fields added with the button mount after the first render.
                  autoFocus={i > 0 && name === ''}
                  className={i > 0 ? 'pr-10' : undefined}
                />
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => setUsernames(names => names.filter((_, j) => j !== i))}
                    aria-label={`Remove ${name || 'this field'}`}
                    className="absolute inset-y-0 right-0 inline-flex w-10 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-3">
            {usernames.length < MAX_PEOPLE && (
              <Button type="button" variant="secondary" onClick={() => setUsernames(names => [...names, ''])}>
                <Plus aria-hidden />
                Add someone
              </Button>
            )}
            <Button type="submit" disabled={loading || entered.length === 0}>
              {entered.length > 1 ? (loading ? 'Comparing…' : 'Compare') : loading ? 'Loading…' : 'Show ratings'}
            </Button>
          </div>
        </form>
        {error && (
          <p role="alert" className="text-[13px] text-neg">
            {error}
          </p>
        )}
        <LoadStatus lookups={lookups} onRetry={handleRetry} />
        {profiles.some(p => p.dummy) && (
          <p className="text-[13px] text-ink-3">These ratings are made up, for local development. Set PLAYPILOT_DATA=live in .env.local to fetch real ones.</p>
        )}
      </section>

      {profiles.length > 1 && (
        <Comparison key={profiles.map(p => p.username).join()} profiles={profiles} />
      )}

      {data && (
        data.ratings.length > 0 ? (
          <div className="flex flex-col gap-20">
            <section>
              <SectionHeading
                title="Rating distribution"
                caption={
                  data.totalRatings !== null && data.totalRatings > data.ratings.length
                    ? `${data.username}. Showing ${data.ratings.length} of ${data.totalRatings} rated titles.`
                    : `${data.username}. Every rated title on the profile.`
                }
              >
                <Segmented
                  label="Type"
                  options={TYPE_FILTERS.map(f => ({ value: f.value, label: `${f.label} · ${typeCounts[f.value]}` }))}
                  value={typeFilter}
                  onChange={handleTypeFilterChange}
                />
              </SectionHeading>
              <RatingsHistogram
                ratings={typeFiltered}
                selectedRating={selectedRating}
                onSelectRating={handleSelectRating}
              />
            </section>

            <RevealSection>
              <TitleList
                ratings={displayedRatings}
                selectedRating={selectedRating}
                onSelectRating={setSelectedRating}
              />
            </RevealSection>
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-line-strong px-6 py-8 text-center text-sm text-ink-3">
            {data.username} has no public ratings. Check the username, or try a profile that has rated something.
          </p>
        )
      )}
    </div>
  )
}
