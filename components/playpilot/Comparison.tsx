'use client'

import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { RevealSection } from '@/components/ui/Motion'
import { Segmented } from '@/components/ui/segmented'
import { SectionHeading } from '@/components/SectionHeading'
import { agreement, closestPair, DISLIKED_MAX, groupTitles, LIKED_MIN, ratersNeeded } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'
import GenreTaste from './GenreTaste'
import { joinNames } from './joinNames'
import RatingDistributions from './RatingDistributions'
import Recommendations from './Recommendations'
import { MARK_COUNT, PersonMark } from './ScoreTrack'
import SharedTitles from './SharedTitles'
import { filterByType, TYPE_FILTERS, type TypeFilter } from './typeFilter'
import type { PlayPilotRatingsResponse } from './types'

const percent = (share: number) => `${Math.round(share * 100)}%`
const chip = (active: boolean) =>
  cn(
    'inline-flex h-8 max-w-full cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[13px]',
    active ? 'border-accent bg-accent-soft text-ink' : 'border-line-strong text-ink-2'
  )

export default function Comparison({ profiles }: { profiles: PlayPilotRatingsResponse[] }) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  // People left out of the shared titles, by place in the form.
  const [excluded, setExcluded] = useState<number[]>([])

  const people = useMemo(
    () => profiles.map((p, index) => ({ index, numbered: profiles.length > MARK_COUNT, name: p.username, ratings: filterByType(p.ratings, typeFilter) })),
    [profiles, typeFilter]
  )
  const everyone = useMemo(
    () => profiles.map(p => ({ uuid: p.uuid, ratings: p.ratings.map(({ id, score, genres }) => ({ id, score, genres })) })),
    [profiles]
  )
  const { members, shared } = useMemo(() => {
    const members = people.filter(p => !excluded.includes(p.index))
    return { members, shared: members.length < 2 ? [] : groupTitles(members.map(p => p.ratings)) }
  }, [people, excluded])
  const closest = useMemo(() => (people.length > 2 ? closestPair(people.map(p => p.ratings)) : null), [people])

  const agreed = agreement(shared)
  const names =
    members.length === people.length && people.length > 2
      ? `All ${['three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][people.length - 3]}`
      : joinNames(members.map(p => p.name))
  const missing = profiles
    .map(p => ({ name: p.username, count: (p.totalRatings ?? 0) - p.ratings.length }))
    .filter(p => p.count > 0)
    .map(p => `${p.count} of ${p.name}'s ratings`)

  const needed = ratersNeeded(members.length)
  const raters = members.length === 2 ? 'both' : needed === members.length ? `all ${needed}` : `at least ${needed} of the ${members.length}`

  const title =
    members.length < 2 ? 'Pick at least two people'
      : agreed === null ? `${names} have no rated titles in common`
        : `${needed < members.length ? 'The group agrees' : `${names} agree`} on ${percent(agreed)} of titles`
  const caption =
    members.length < 2 ? 'Turn people on below to see the titles they share.'
      : agreed === null ? (members.length > 2 ? 'Turn someone off to find titles the rest share.' : 'The sections below still work.')
        : `${shared.length} ${shared.length === 1 ? 'title' : 'titles'} rated by ${raters}.`

  return (
    <div className="flex flex-col gap-14 md:gap-20">
      <section>
        <RatingDistributions
          people={people}
          note={missing.length > 0 ? `PlayPilot didn't return ${joinNames(missing)}, so those are missing on this page.` : undefined}
        >
          <Segmented label="Type" options={TYPE_FILTERS} value={typeFilter} onChange={setTypeFilter} />
        </RatingDistributions>
      </section>

      <RevealSection>
        <SectionHeading
          title={title}
          caption={
            <>
              {caption}
              {closest && ` ${joinNames(closest.pair.map(i => people[i].name))} agree most, on ${percent(closest.agreement)}.`}
            </>
          }
          info={
            <>
              <p>People agree on a title when {needed < members.length ? 'the scores they gave' : 'their scores'} are at most one point apart.{members.length > 4 && ' With five or more people, at least half must have rated it.'}</p>
              <p>Liked: {LIKED_MIN} or higher from everyone who rated it. Disliked: {DISLIKED_MAX} or lower from everyone. Disagree: three or more points apart.</p>
            </>
          }
        />

        {people.length > 2 && (
          <div role="group" aria-label="People to include" className="mb-4 flex flex-wrap gap-2">
            <button type="button" aria-pressed={excluded.length === 0} onClick={() => setExcluded(excluded.length === 0 ? people.map(p => p.index) : [])} className={chip(excluded.length === 0)}>
              Everyone
            </button>
            {people.map(person => {
              const { index, name } = person
              const included = !excluded.includes(index)
              return (
                <button
                  key={index}
                  type="button"
                  role="checkbox"
                  aria-checked={included}
                  onClick={() => setExcluded(list => (included ? [...list, index] : list.filter(i => i !== index)))}
                  className={chip(included)}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-[4px] border',
                      included ? 'border-accent bg-accent text-accent-ink' : 'border-line-strong'
                    )}
                  >
                    {included && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="truncate">{name}</span>
                  <PersonMark person={person} className={person.numbered || index === 0 ? undefined : 'scale-75'} />
                </button>
              )
            })}
          </div>
        )}

        {agreed !== null && <SharedTitles key={members.map(p => p.index).join('-')} people={members} shared={shared} />}
      </RevealSection>

      <RevealSection>
        <Recommendations people={people} everyone={everyone} pageType={typeFilter} />
      </RevealSection>

      <RevealSection>
        <GenreTaste people={people} />
      </RevealSection>
    </div>
  )
}
