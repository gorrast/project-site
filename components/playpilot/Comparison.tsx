'use client'

import { useMemo, useState } from 'react'
import { RevealSection } from '@/components/ui/Motion'
import { Segmented } from '@/components/ui/segmented'
import { SectionHeading } from '@/components/SectionHeading'
import { genreGaps, MIN_TITLES_PER_GENRE, sharedTitles, summarize } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import { joinNames } from './joinNames'
import Recommendations from './Recommendations'
import { figureColor, PersonLegend, ScoreTrack } from './ScoreTrack'
import SharedTitles from './SharedTitles'
import { countByType, filterByType, TYPE_FILTERS, type TypeFilter } from './typeFilter'
import type { Person, PlayPilotRatingsResponse } from './types'

const percent = (share: number) => `${Math.round(share * 100)}%`

function averagesText(averages: number[], people: Person[]) {
  if (people.length > 2) {
    return `On the same titles, the average score is ${joinNames(people.map((p, i) => `${averages[i].toFixed(1)} from ${p.name}`))}.`
  }
  const lean = averages[0] - averages[1]
  if (Math.abs(lean) < 0.05) return `On the same titles, ${people[0].name} and ${people[1].name} give the same score on average.`
  const [higher, lower] = lean > 0 ? people : [people[1], people[0]]
  return `On the same titles, ${higher.name} scores ${Math.abs(lean).toFixed(1)} higher than ${lower.name} on average.`
}

/** Everyone together, then each pair. With two people that's one and the same. */
function groupsOf(people: Person[]): Person[][] {
  if (people.length === 2) return [people]
  return [people, ...people.flatMap((a, i) => people.slice(i + 1).map(b => [a, b]))]
}

const groupKey = (people: Person[]) => people.map(p => p.index).join('-')

export default function Comparison({ profiles }: { profiles: PlayPilotRatingsResponse[] }) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const { people, groups } = useMemo(() => {
    const people = profiles.map((p, index) => ({ index, name: p.username, ratings: filterByType(p.ratings, typeFilter) }))
    const [everyone, ...pairs] = groupsOf(people).map(members => {
      const shared = sharedTitles(members.map(p => p.ratings))
      return { key: groupKey(members), members, shared, summary: summarize(shared) }
    })
    // Closest pair first.
    pairs.sort((x, y) => (y.summary?.withinOne ?? -1) - (x.summary?.withinOne ?? -1))
    return { people, groups: [everyone, ...pairs] }
  }, [profiles, typeFilter])

  // Four people can easily share nothing; start on the first group that has something to show.
  const { key, members, shared, summary } =
    groups.find(g => g.key === selectedKey) ?? groups.find(g => g.summary) ?? groups[0]
  const everyone = members.length === people.length && people.length > 2
  const names = joinNames(members.map(p => p.name))
  const genres = useMemo(() => genreGaps(shared), [shared])

  const typeCounts = useMemo(
    () => countByType(sharedTitles(members.map(m => profiles[m.index].ratings)).map(s => s.title)),
    [members, profiles]
  )
  const missing = profiles
    .map(p => ({ name: p.username, count: (p.totalRatings ?? 0) - p.ratings.length }))
    .filter(p => p.count > 0)
    .map(p => `${p.count} of ${p.name}'s ratings`)

  return (
    <div className="flex flex-col gap-20">
      <section>
        <SectionHeading
          title={
            summary
              ? `${everyone ? `All ${people.length === 3 ? 'three' : 'four'}` : names} agree on ${percent(summary.withinOne)} of titles`
              : `${names} have no rated titles in common`
          }
          caption={
            <>
              {summary
                ? `${shared.length} ${shared.length === 1 ? 'title' : 'titles'} rated by ${everyone ? 'everyone' : 'both'}. They agree when their scores are at most one point apart.`
                : 'Pick another group or type. The recommendations below still work.'}
              {missing.length > 0 && ` Missing here because PlayPilot didn't return them: ${joinNames(missing)}.`}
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

        {groups.length > 1 && (
          <div role="group" aria-label="Who to compare" className="mb-4 flex flex-wrap gap-2">
            {groups.map(g => (
              <button
                key={g.key}
                type="button"
                aria-pressed={g.key === key}
                onClick={() => setSelectedKey(g.key)}
                className={cn(
                  'inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1 text-left text-[13px]',
                  g.key === key ? 'border-accent bg-accent-soft text-ink' : 'border-line-strong text-ink-2'
                )}
              >
                {g === groups[0] ? 'Everyone' : joinNames(g.members.map(p => p.name))}
                <span className="font-mono tabular-nums">{g.summary ? percent(g.summary.withinOne) : '–'}</span>
              </button>
            ))}
          </div>
        )}

        {summary && <SharedTitles key={key} people={members} shared={shared} />}
      </section>

      <RevealSection>
        <Recommendations people={people} />
      </RevealSection>

      {summary && genres.length > 0 && (
        <RevealSection>
          <SectionHeading
            title="Taste by genre"
            caption={`${averagesText(summary.averages, members)} Genres with at least ${MIN_TITLES_PER_GENRE} shared titles, widest gap first.`}
          >
            <PersonLegend people={members} />
          </SectionHeading>
          <ul className="grid gap-x-12 rounded-2xl border border-line bg-surface px-4 py-2 sm:px-6 lg:grid-cols-2">
            {genres.map(g => (
              <li key={g.genre} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-2 sm:grid-cols-[130px_minmax(0,1fr)_auto]">
                <div className="min-w-0 text-sm font-medium">
                  {g.genre} <span className="font-mono text-xs font-normal text-ink-3 tabular-nums">{g.count}</span>
                </div>
                <ScoreTrack people={members} scores={g.averages} className="order-last col-span-2 sm:order-none sm:col-span-1" />
                <div className="flex gap-3 font-mono text-sm font-medium tabular-nums">
                  {members.map((p, i) => (
                    <span key={p.index} className={cn('w-8 text-right', figureColor(p.index))}>
                      <span className="sr-only">{p.name} </span>{g.averages[i].toFixed(1)}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </RevealSection>
      )}
    </div>
  )
}
