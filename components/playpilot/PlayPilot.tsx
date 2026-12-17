'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Comparison from './Comparison'
import RatingsHistogram from './RatingsHistogram'
import TitleList from './TitleList'
import { countByType, filterByType, TYPE_FILTERS, type TypeFilter } from './typeFilter'
import { PlayPilotRatingsResponse } from './types'
import { loadProfile } from '@/lib/playpilot/loadProfile'
import type { ResolveProfileRetryInfo } from '@/lib/playpilot/resolveProfile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { RevealHeading, RevealSection } from '@/components/ui/Motion'
import { SectionHeading } from '@/components/SectionHeading'

const normalize = (username: string) => username.toLowerCase().replace(/\s+/g, '')

interface PlayPilotProps {
  initialUser: string
  initialOther: string
}

export default function PlayPilot({ initialUser, initialOther }: PlayPilotProps) {
  const [username, setUsername] = useState(initialUser)
  const [other, setOther] = useState(initialOther)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<PlayPilotRatingsResponse[]>([])
  const [retry, setRetry] = useState<(ResolveProfileRetryInfo & { username: string }) | null>(null)
  const [countdown, setCountdown] = useState(0)
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [selectedRating, setSelectedRating] = useState<number | null>(null)
  const request = useRef<AbortController | null>(null)
  // PlayPilot blocks lookups at random. When one of two fails, trying again only fetches that one.
  const kept = useRef(new Map<string, PlayPilotRatingsResponse>())

  useEffect(() => {
    if (countdown <= 0) return
    const timer = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [countdown])

  const load = useCallback(async (usernames: string[]) => {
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

    try {
      const loaded = await Promise.all(usernames.map(async name => {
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
      if (!signal.aborted) {
        setProfiles(loaded)
        kept.current.clear()
      }
    } catch (err) {
      if (!signal.aborted) setError(`Couldn't load ratings for ${err instanceof Error ? err.message : 'this profile'}. Check the username, or try again in a minute.`)
    } finally {
      if (!signal.aborted) {
        setLoading(false)
        setRetry(null)
        setCountdown(0)
      }
    }
  }, [])

  // A shared link carries the usernames, so it loads without a click.
  useEffect(() => {
    const usernames = [normalize(initialUser), normalize(initialOther)].filter(Boolean)
    if (usernames.length > 0) load([...new Set(usernames)])
    return () => request.current?.abort()
  }, [initialUser, initialOther, load])

  function handleSubmit() {
    const first = normalize(username)
    const second = normalize(other)
    if (!first) return
    if (first === second) {
      setError('Both fields have the same username. Enter someone else to compare with, or leave the second field empty.')
      return
    }
    const params = new URLSearchParams({ user: first, ...(second && { with: second }) })
    window.history.replaceState(null, '', `?${params}`)
    load(second ? [first, second] : [first])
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
          See what two PlayPilot users both like, where they disagree, and what each should watch next.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={e => { e.preventDefault(); handleSubmit() }}
        >
          <label className="flex min-w-[min(100%,260px)] flex-col gap-1.5">
            <span className="text-[13px] font-medium">Your PlayPilot username</span>
            <Input type="text" value={username} onChange={e => setUsername(e.target.value)} autoComplete="off" />
          </label>
          <label className="flex min-w-[min(100%,260px)] flex-col gap-1.5">
            <span className="text-[13px] font-medium">Compare with (optional)</span>
            <Input type="text" value={other} onChange={e => setOther(e.target.value)} autoComplete="off" />
          </label>
          <Button type="submit" disabled={loading || !username.trim()}>
            {other.trim() ? (loading ? 'Comparing…' : 'Compare') : loading ? 'Generating…' : 'Generate'}
          </Button>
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

      {profiles.length === 2 && (
        <Comparison key={profiles.map(p => p.username).join()} a={profiles[0]} b={profiles[1]} />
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
