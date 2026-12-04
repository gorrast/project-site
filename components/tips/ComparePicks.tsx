'use client'

import { SectionHeading } from '@/components/SectionHeading'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useT, type TextKey } from '@/lib/tips/text'
import type { Match, MatchPick, Picks } from '@/lib/tips/types'
import { bonusText } from '@/lib/tournaments'
import { cn } from '@/lib/utils'
import { useAnswerText } from './BonusPicks'
import { outcome } from './MatchPicks'
import { useTournament } from './TournamentShell'
import { CARD } from './ui'

interface Side {
  name: string
  picks: Picks
}

const HEAD = 'max-w-24 truncate sm:max-w-40'

/** Two players' picks side by side: the group matches where they differ, then stages and bonus answers. */
export function ComparePicks({ a, b }: { a: Side; b: Side }) {
  const { t } = useT()
  const { tournament, matches, stages, questions, teamById } = useTournament()
  const { given } = useAnswerText()
  const name = (id: number | null) => (id === null ? '?' : teamById.get(id)?.name ?? '?')
  const group = matches.filter(m => m.stage === 'group')
  const differ = group.filter(m => a.picks.matches[m.id] !== b.picks.matches[m.id])
  // Matches neither player picked count as neither the same nor a difference.
  const same = group.filter(m => a.picks.matches[m.id] && a.picks.matches[m.id] === b.picks.matches[m.id]).length

  const pickCell = (m: Match, pick: MatchPick | undefined) => {
    const played = m.home_score !== null
    return (
      <TableCell className={cn('text-center font-mono', !pick ? 'text-ink-3' : played && outcome(m) === pick ? 'text-pos' : played ? 'text-neg' : 'text-ink')}>
        {pick ?? '–'}
      </TableCell>
    )
  }
  const teams = (ids: number[]) => (ids.length ? ids.map(name).join(', ') : '–')

  return (
    <div className="flex flex-col gap-20">
      <section>
        <SectionHeading
          title={t('groupMatches')}
          caption={t('compareSame', { same, total: group.length })}
        />
        {differ.length > 0 && (
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">{t('match')}</TableHead>
                  <TableHead className="text-center">{t('result')}</TableHead>
                  <TableHead className={cn(HEAD, 'text-center')}>{a.name}</TableHead>
                  <TableHead className={cn(HEAD, 'pr-5 text-center')}>{b.name}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {differ.map(m => (
                  <TableRow key={m.id}>
                    <TableCell className="pl-5 text-sm whitespace-normal">{name(m.home_team_id)} – {name(m.away_team_id)}</TableCell>
                    <TableCell className="text-center font-mono text-[13px] text-ink-3 tabular-nums">
                      {m.home_score === null ? '' : `${m.home_score}–${m.away_score}`}
                    </TableCell>
                    {pickCell(m, a.picks.matches[m.id])}
                    {pickCell(m, b.picks.matches[m.id])}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section>
        <SectionHeading title={t('stagePicks')} />
        <div className="flex flex-col gap-4">
          {stages.map(stage => {
            const mine = a.picks.stages[stage.stage] ?? []
            const theirs = b.picks.stages[stage.stage] ?? []
            const rows: [string, number[]][] = [
              [t('both'), mine.filter(id => theirs.includes(id))],
              [t('onlyOne', { name: a.name }), mine.filter(id => !theirs.includes(id))],
              [t('onlyOne', { name: b.name }), theirs.filter(id => !mine.includes(id))],
            ]
            return (
              <section key={stage.stage} className={CARD}>
                <h3 className="mb-3 text-lg font-semibold tracking-[-0.01em]">{t(`title_${stage.stage}` as TextKey)}</h3>
                <dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-1.5 text-sm">
                  {rows.map(([label, ids]) => (
                    <div key={label} className="contents">
                      <dt className="truncate text-ink-3">{label}</dt>
                      <dd className={ids.length ? 'text-ink' : 'text-ink-3'}>{teams(ids)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )
          })}
        </div>
      </section>

      <section>
        <SectionHeading title={t('bonusPicks')} />
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">{t('question')}</TableHead>
                <TableHead className={HEAD}>{a.name}</TableHead>
                <TableHead className={cn(HEAD, 'pr-5')}>{b.name}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {questions.filter(q => q.active).map(q => (
                <TableRow key={q.question_key}>
                  <TableCell className="pl-5 text-sm whitespace-normal">{bonusText(tournament.slug, q.question_key).text}</TableCell>
                  <TableCell className="font-mono text-[13px]">{given(q, a.picks.bonus[q.question_key]) ?? '–'}</TableCell>
                  <TableCell className="pr-5 font-mono text-[13px]">{given(q, b.picks.bonus[q.question_key]) ?? '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}

