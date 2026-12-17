'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Comparison from './Comparison'
import RatingsHistogram from './RatingsHistogram'
import TitleList from './TitleList'
import { countByType, filterByType, TYPE_FILTERS, type TypeFilter } from './typeFilter'
import { PlayPilotRatingsResponse } from './types'
import { loadProfile } from '@/lib/playpilot/loadProfile'
import type { ResolveProfileRetryInfo } from '@/lib/playpilot/resolveProfile'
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
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<PlayPilotRatingsResponse[]>([])
  const [retry, setRetry] = useState<(ResolveProfileRetryInfo & { username: string }) | null>(null)
  const [countdown, setCountdown] = useState(0)
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [selectedRating, setSelectedRating] = useState<number | null>(null)
  const request = useRef<AbortController | null>(null)
  // PlayPilot blocks lookups at random. When some fail, trying again only fetches those.
  const kept = useRef(new Map<string, PlayPilotRatingsResponse>())

  useEffect(() => {
    if (countdown <= 0) return
    const timer = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [countdown])

  const load = useCallback(async (names: string[]) => {
    request.current?.abort()
    const controller = new AbortController()
    const { signal } = controller
    request.current = controller

    setLoading(true)
    setError(null)
    setProfiles([])
    setRetry(null)
    setCountdown(0)
    setTypeFilter('all')
    setSelectedRating(null)

    const loaded = await Promise.allSettled(names.map(async name => {
      const earlier = kept.current.get(name)
      if (earlier) return earlier
      try {
        const profile = await loadProfile(name, {
          signal,
          onRetry: info => {
            setRetry({ ...info, username: name })
            setCountdown(Math.round(info.waitMs / 1000))
          },
        })
        kept.current.set(name, profile)
        return profile
      } catch (err) {
        throw new Error(`${name}: ${err instanceof Error ? err.message : 'Failed to fetch ratings'}`)
      }
    }))
    if (signal.aborted) return

    const failures = loaded.flatMap(result => (result.status === 'rejected' ? [result.reason.message] : []))
    if (failures.length > 0) {
      setError(`Couldn't load ratings for ${failures.join('; ')}. Check the username, or try again in a minute.`)
    } else {
      setProfiles(loaded.flatMap(result => (result.status === 'fulfilled' ? [result.value] : [])))
      kept.current.clear()
    }
    setLoading(false)
    setRetry(null)
    setCountdown(0)
  }, [])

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
    load(entered)
  }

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
          See how a PlayPilot user rates films and series. Add others to find what you all like, where you disagree, who rates kindest, and what each should watch next.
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
        {loading && (
          <p className="text-sm text-ink-3" aria-live="polite">
            {retry
              ? `${retry.username}: attempt ${retry.attempt} of ${retry.maxAttempts} failed (HTTP ${retry.status}). Retrying${countdown > 0 ? ` in ${countdown}s` : ''}…`
              : 'Fetching ratings…'}
          </p>
        )}
        {error && (
          <p role="alert" className="text-[13px] text-neg">
            {error}
          </p>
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
