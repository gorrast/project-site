'use client'

import { useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { SectionHeading } from '@/components/SectionHeading'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { useLoad, useSession } from '@/lib/tips/hooks'
import { picksNeeded } from '@/lib/tips/standings'
import { useT } from '@/lib/tips/text'
import {
  addStagePick, clearBonus, fetchParticipants, fetchPicks, fetchPoints, fetchSplit, leaveTournament, removeStagePick, replaceStagePick,
  saveBonus, saveMatchPick,
} from '@/lib/tips/queries'
import type { BonusAnswer, Match, MatchPick } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
import { BonusPicks } from './BonusPicks'
import { ComparePicks } from './ComparePicks'
import { MatchPicks } from './MatchPicks'
import { StagePicks, type StageChange } from './StagePicks'
import { TipsAuthGate } from './TipsAuthGate'
import { useTournament } from './TournamentShell'
import { LoadState, Notice } from './ui'
import { usePicks } from './usePicks'

function Sections({ matches, stages, bonus }: { matches: ReactNode; stages: ReactNode; bonus: ReactNode }) {
  const { t } = useT()
  return (
    <div className="flex flex-col gap-20">
      <section><SectionHeading title={t('groupMatches')} caption={t('groupMatchesCaption')} />{matches}</section>
      <section><SectionHeading title={t('stagePicks')} caption={t('stagePicksCaption')} />{stages}</section>
      <section><SectionHeading title={t('bonusPicks')} caption={t('bonusCaption')} />{bonus}</section>
    </div>
  )
}

function Leave({ userId, onLeft }: { userId: string; onLeft: () => void }) {
  const { t } = useT()
  const { tournament } = useTournament()
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!asking) return <Button variant="ghost" size="sm" className="self-start" onClick={() => setAsking(true)}>{t('leave')}</Button>
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-ink-2">{t('leaveWarning')}</p>
      {failed && <Notice kind="error">{t('errGeneric')}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => leaveTournament(tournament.id, userId).then(onLeft, () => setFailed(true))}>{t('leaveConfirm')}</Button>
        <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>{t('cancel')}</Button>
      </div>
    </div>
  )
}

function Editor({ userId, onLeft }: { userId: string; onLeft: () => void }) {
  const { t } = useT()
  const { tournament, stages, matches, questions } = useTournament()
  const { picks, failed, reload, change, state } = usePicks(tournament.id, userId)
  if (!picks) return <LoadState failed={failed} reload={reload} />

  const tid = tournament.id
  const active = questions.filter(q => q.active)
  const total = picksNeeded(matches, stages, questions)
  const done =
    Object.keys(picks.matches).length +
    Object.values(picks.stages).reduce((sum, ids) => sum + ids.length, 0) +
    active.filter(q => picks.bonus[q.question_key]).length

  const onPick = (match: Match, pick: MatchPick) =>
    change(p => ({ ...p, matches: { ...p.matches, [match.id]: pick } }), () => saveMatchPick(tid, userId, match.id, pick))

  const onStage = ({ stage, add, remove }: StageChange) =>
    change(
      p => {
        const list = p.stages[stage] ?? []
        // A replaced team keeps its place, so the field the player edited stays put.
        const next = add === undefined ? list.filter(id => id !== remove)
          : remove === undefined ? [...list, add]
          : list.map(id => (id === remove ? add : id))
        return { ...p, stages: { ...p.stages, [stage]: next } }
      },
      async () => {
        if (add !== undefined && remove !== undefined) await replaceStagePick(tid, userId, stage, remove, add)
        else if (add !== undefined) await addStagePick(tid, userId, stage, add)
        else if (remove !== undefined) await removeStagePick(tid, userId, stage, remove)
      }
    )

  const onAnswer = (key: string, answer: BonusAnswer | null) =>
    change(
      p => {
        const bonus = { ...p.bonus }
        if (answer) bonus[key] = answer
        else delete bonus[key]
        return { ...p, bonus }
      },
      () => (answer ? saveBonus(tid, userId, key, answer) : clearBonus(tid, userId, key))
    )

  return (
    <>
      <div className="sticky top-16 z-10 -mx-1 mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line bg-page px-1 py-3">
        <span className={cn('font-mono text-sm tabular-nums', done === total ? 'text-accent-text' : 'text-ink')}>{t('progress', { done, total })}</span>
        <span role="status" className={cn('text-[13px]', state === 'error' ? 'text-neg' : 'text-ink-3')}>
          {t(state === 'saving' ? 'saving' : state === 'error' ? 'saveError' : 'allSaved')}
        </span>
      </div>
      <Sections
        matches={<MatchPicks picks={picks} onPick={onPick} />}
        stages={<StagePicks picks={picks} onChange={onStage} />}
        bonus={<BonusPicks picks={picks} onAnswer={onAnswer} />}
      />
      <div className="mt-20 flex flex-col"><Leave userId={userId} onLeft={onLeft} /></div>
    </>
  )
}

/** After the lock everyone's picks are public. ?player= picks whose, ?vs= compares with a second player. */
function Viewer() {
  const { t } = useT()
  const router = useRouter()
  const params = useSearchParams()
  const { tournament } = useTournament()
  const session = useSession()
  const people = useLoad(`${tournament.id}`, () => fetchParticipants(tournament.id))
  const known = (id: string | null | undefined) => !!id && !!people.data?.some(p => p.user_id === id)
  const selected = [params.get('player'), session?.user.id].find(known) ?? people.data?.[0]?.user_id ?? null
  const versus = params.get('vs')
  const other = versus !== selected && known(versus) ? versus : null
  const split = useLoad(people.data ? `${tournament.id}` : null, () => fetchSplit(tournament.id, people.data!.length))
  const shown = useLoad(selected && `${tournament.id}:${selected}:${other}`, async () => {
    const [picks, points, otherPicks] = await Promise.all([
      fetchPicks(tournament.id, selected!),
      fetchPoints(tournament.id, selected!),
      other ? fetchPicks(tournament.id, other) : null,
    ])
    return { picks, points, otherPicks }
  })

  if (!people.data || session === undefined) return <LoadState failed={people.failed} reload={people.reload} />
  if (!selected) return <p className="text-sm text-ink-3">{t('noPicks')}</p>
  const nameOf = (id: string) => people.data!.find(p => p.user_id === id)?.display_name ?? '?'
  const go = (player: string, vs: string | null) =>
    router.replace(`/tips/${tournament.slug}/predictions?player=${player}${vs ? `&vs=${vs}` : ''}`, { scroll: false })
  return (
    <>
      <div className="mb-10 flex flex-wrap gap-4">
        <label className="flex w-72 max-w-full flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{t('showPlayer')}</span>
          <NativeSelect value={selected} onChange={e => go(e.target.value, other)}>
            {people.data.map(p => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
          </NativeSelect>
        </label>
        <label className="flex w-72 max-w-full flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{t('compareWith')}</span>
          <NativeSelect value={other ?? ''} onChange={e => go(selected, e.target.value || null)}>
            <option value="">{t('compareNobody')}</option>
            {people.data.filter(p => p.user_id !== selected).map(p => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
          </NativeSelect>
        </label>
      </div>
      {!shown.data ? <LoadState failed={shown.failed} reload={shown.reload} /> : shown.data.otherPicks && other ? (
        <ComparePicks a={{ name: nameOf(selected), picks: shown.data.picks }} b={{ name: nameOf(other), picks: shown.data.otherPicks }} />
      ) : (
        <>
          {split.data && <p className="-mt-6 mb-10 max-w-[640px] text-[13px] text-ink-3">{t('splitNote')}</p>}
          <Sections
            matches={<MatchPicks picks={shown.data.picks} points={shown.data.points} split={split.data} />}
            stages={<StagePicks picks={shown.data.picks} points={shown.data.points} split={split.data} />}
            bonus={<BonusPicks picks={shown.data.picks} points={shown.data.points} />}
          />
        </>
      )}
    </>
  )
}

export function PredictionsForm() {
  const { locked } = useTournament()
  if (locked) return <Viewer />
  return <TipsAuthGate>{({ userId, recheck }) => <Editor userId={userId} onLeft={recheck} />}</TipsAuthGate>
}
