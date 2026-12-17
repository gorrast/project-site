'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Comparison from './Comparison'
import LoadStatus, { type Lookup } from './LoadStatus'
import RatingsHistogram from './RatingsHistogram'
import TitleList from './TitleList'
import UsernameFields from './UsernameFields'
import { countByType, filterByType, TYPE_FILTERS, type TypeFilter } from './typeFilter'
import { loadProfile } from '@/lib/playpilot/loadProfile'
import { motion, useReducedMotion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { calmTransition, RevealHeading, RevealSection } from '@/components/ui/Motion'
import { SectionHeading } from '@/components/SectionHeading'

/** At most this many people are fetched at once; each takes dozens of requests to PlayPilot. */
const PARALLEL_LOOKUPS = 4
/** How long the finished progress rows stay before the results replace them: longer when there's a check mark to draw. */
const SETTLE_MS = 900
const SETTLE_ALL_DONE_MS = 1700

const normalize = (username: string) => username.toLowerCase().replace(/\s+/g, '')

/** Keeps the address shareable: it always opens what's on the page. */
function showInUrl(names: string[]) {
  const params = new URLSearchParams(names.map((name, i) => [i === 0 ? 'user' : 'with', name]))
  window.history.replaceState(null, '', names.length > 0 ? `?${params}` : window.location.pathname)
}

export default function PlayPilot({ linkedUsernames }: { linkedUsernames: string[] }) {
  const [usernames, setUsernames] = useState(linkedUsernames)
  const entered = usernames.map(normalize).filter(Boolean)
  const [lookups, setLookups] = useState<Lookup[]>([])
  const [error, setError] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [selectedRating, setSelectedRating] = useState<number | null>(null)
  const request = useRef<AbortController | null>(null)

  const reduced = useReducedMotion()

  const loading = lookups.some(l => l.status === 'loading')
  // Stays on for a moment after the last profile, so its bars can settle before the results appear.
  const failed = lookups.some(l => l.status === 'failed')
  const [settling, setSettling] = useState(false)
  const busy = loading || settling
  useEffect(() => {
    if (loading || !settling) return
    const timer = setTimeout(() => setSettling(false), failed ? SETTLE_MS : SETTLE_ALL_DONE_MS)
    return () => clearTimeout(timer)
  }, [loading, settling, failed])

  const fetchProfile = useCallback(async (name: string, signal: AbortSignal) => {
    const update = (lookup: Lookup) => {
      if (!signal.aborted) setLookups(list => list.map(l => (l.username === name ? lookup : l)))
    }
    update({ username: name, status: 'loading' })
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
    setLookups(names.map(name => reuse.find(l => l.username === name) ?? { username: name, status: 'loading', queued: true }))
    setSettling(true)

    const queue = names.filter(name => !reuse.some(l => l.username === name))
    const work = async () => {
      for (let name = queue.shift(); name && !controller.signal.aborted; name = queue.shift()) {
        await fetchProfile(name, controller.signal)
      }
    }
    for (let i = 0; i < PARALLEL_LOOKUPS; i++) work()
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
    showInUrl(entered)

    const done = lookups.filter(l => l.status === 'done')
    const reuse = done.filter(l => entered.includes(l.username))
    // Asking for the same people again means they want fresh ratings.
    if (reuse.length === entered.length) return load(entered)
    // Adding someone leaves the current results up; swapping someone out would show a half comparison.
    const held = reuse.length < done.length
    load(entered, reuse.map(l => ({ ...l, held })))
  }

  function handleRemove(name: string) {
    const remaining = lookups.filter(l => l.username !== normalize(name))
    if (remaining.length === lookups.length) return
    setLookups(list => list.filter(l => l.username !== normalize(name)))
    showInUrl(remaining.map(l => l.username))
  }

  function handleRetry(name: string) {
    if (!request.current) return
    setLookups(list => list.map(l =>
      l.username === name ? { username: name, status: 'loading' } : l.status === 'done' && !busy ? { ...l, held: false } : l
    ))
    setSettling(true)
    fetchProfile(name, request.current.signal)
  }

  // Finished profiles appear together once everyone is in, so the page doesn't rebuild for each one.
  const profiles = useMemo(
    () => lookups.flatMap(l => (l.status === 'done' && !(busy && l.held) ? [l.profile] : [])),
    [lookups, busy]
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
        <form className="mt-3 flex flex-col items-start gap-4" onSubmit={e => { e.preventDefault(); handleSubmit() }}>
          <UsernameFields initial={linkedUsernames} onChange={setUsernames} onRemove={handleRemove} />
          <Button type="submit" disabled={busy || entered.length === 0}>
            {entered.length > 1 ? (busy ? 'Comparing…' : 'Compare') : busy ? 'Loading…' : 'Show ratings'}
          </Button>
        </form>
        {error && (
          <p role="alert" className="text-[13px] text-neg">
            {error}
          </p>
        )}
        <LoadStatus lookups={lookups} busy={busy} onRetry={handleRetry} />
        {profiles.some(p => p.dummy) && (
          <p className="text-[13px] text-ink-3">These ratings are made up, for local development. Set PLAYPILOT_DATA=live in .env.local to fetch real ones.</p>
        )}
      </section>

      {profiles.length > 0 && (
        <motion.div
          key={profiles.map(p => p.username).join()}
          initial={reduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...calmTransition, duration: 0.5 }}
        >
          {profiles.length > 1 && (
            <Comparison profiles={profiles} />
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
        </motion.div>
      )}
    </div>
  )
}
