'use client'

import { useMemo, useState } from 'react'
import { RevealSection } from '@/components/ui/Motion'
import { Segmented } from '@/components/ui/segmented'
import { SectionHeading } from '@/components/SectionHeading'
import { genreGaps, MIN_TITLES_PER_GENRE, sharedTitles, summarize } from '@/lib/playpilot/compare'
import Recommendations from './Recommendations'
import { PersonMark, ScoreTrack } from './ScoreTrack'
import TasteMap from './TasteMap'
import { countByType, filterByType, TYPE_FILTERS, type TypeFilter } from './typeFilter'
import type { PlayPilotRatingsResponse } from './types'

function leanText(lean: number, nameA: string, nameB: string) {
  if (Math.abs(lean) < 0.05) return `On the same titles, ${nameA} and ${nameB} give the same score on average.`
  const [higher, lower] = lean > 0 ? [nameA, nameB] : [nameB, nameA]
  return `On the same titles, ${higher} scores ${Math.abs(lean).toFixed(1)} higher than ${lower} on average.`
}

export default function Comparison({ a, b }: { a: PlayPilotRatingsResponse; b: PlayPilotRatingsResponse }) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')

  const allShared = useMemo(() => sharedTitles(a.ratings, b.ratings), [a, b])
  const typeCounts = useMemo(() => countByType(allShared.map(s => s.title)), [allShared])
  const view = useMemo(() => {
    const ratingsA = filterByType(a.ratings, typeFilter)
    const ratingsB = filterByType(b.ratings, typeFilter)
    const shared = sharedTitles(ratingsA, ratingsB)
    return { ratingsA, ratingsB, shared, summary: summarize(shared), genres: genreGaps(shared) }
  }, [a, b, typeFilter])

  const missing = [a, b]
    .map(p => ({ name: p.username, count: (p.totalRatings ?? 0) - p.ratings.length }))
    .filter(p => p.count > 0)
    .map(p => `${p.count} of ${p.name}'s ratings`)

  return (
    <div className="flex flex-col gap-20">
      <section>
        <SectionHeading
          title={
            view.summary
              ? `${a.username} and ${b.username} agree on ${Math.round(view.summary.withinOne * 100)}% of titles`
              : `${a.username} and ${b.username} have no rated titles in common`
          }
          caption={
            <>
              {view.summary
                ? `${view.shared.length} titles rated by both. They agree when their scores are at most one point apart.`
                : 'The recommendations below still work, ordered by score.'}
              {missing.length > 0 && ` Missing here because PlayPilot didn't return them: ${missing.join(' and ')}.`}
            </>
          }
        >
          <Segmented
            label="Type"
            options={TYPE_FILTERS.map(f => ({ value: f.value, label: `${f.label} · ${typeCounts[f.value]}` }))}
            value={typeFilter}
            onChange={setTypeFilter}
          />
        </SectionHeading>
        {view.summary && <TasteMap shared={view.shared} nameA={a.username} nameB={b.username} />}
      </section>

      <RevealSection>
        <Recommendations
          a={{ name: a.username, ratings: view.ratingsA }}
          b={{ name: b.username, ratings: view.ratingsB }}
        />
      </RevealSection>

      {view.summary && view.genres.length > 0 && (
        <RevealSection>
          <SectionHeading
            title="Taste by genre"
            caption={`${leanText(view.summary.lean, a.username, b.username)} Genres with at least ${MIN_TITLES_PER_GENRE} shared titles, widest gap first.`}
          >
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
              <span className="inline-flex items-center gap-2"><PersonMark person="a" />{a.username}</span>
              <span className="inline-flex items-center gap-2"><PersonMark person="b" />{b.username}</span>
            </div>
          </SectionHeading>
          <ul className="grid gap-x-12 rounded-2xl border border-line bg-surface px-4 py-2 sm:px-6 lg:grid-cols-2">
            {view.genres.map(g => (
              <li key={g.genre} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-2.5 sm:grid-cols-[150px_minmax(0,1fr)_auto]">
                <div className="min-w-0 text-sm font-medium">
                  {g.genre} <span className="font-mono text-xs font-normal text-ink-3 tabular-nums">{g.count}</span>
                </div>
                <ScoreTrack a={g.a} b={g.b} className="order-last col-span-2 sm:order-none sm:col-span-1" />
                <div className="flex gap-3 font-mono text-sm font-medium tabular-nums">
                  <span className="w-8 text-right text-accent-text"><span className="sr-only">{a.username} </span>{g.a.toFixed(1)}</span>
                  <span className="w-8 text-right"><span className="sr-only">{b.username} </span>{g.b.toFixed(1)}</span>
                </div>
              </li>
            ))}
          </ul>
        </RevealSection>
      )}
    </div>
  )
}
