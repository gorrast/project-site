'use client'

import { useState } from 'react'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { useReducedMotion } from 'motion/react'
import { SectionHeading } from '@/components/SectionHeading'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { NativeSelect } from '@/components/ui/native-select'
import { useT } from '@/lib/tips/text'
import type { AnalysisData } from '@/lib/tips/queries'
import type { LeaderboardRow } from '@/lib/tips/types'

/** One line per player, one of them highlighted (DESIGN.md › Principles 4). */
export function ChanceChart({ analysis, players, initial }: { analysis: AnalysisData; players: LeaderboardRow[]; initial?: string }) {
  const { t, percent, points, date, day } = useT()
  const reduced = useReducedMotion()
  const [chosen, setChosen] = useState<string | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const focus = [chosen, initial].find(id => players.some(p => p.user_id === id)) ?? players[0].user_id
  const latest = analysis.runs.at(-1)!

  const data = analysis.runs.map(run => ({
    time: new Date(run.created_at).getTime(),
    ...Object.fromEntries([...(analysis.chances.get(run.id) ?? [])].map(([user, c]) => [user, c.p_win])),
  }))
  const shownRun = (hovered === null ? undefined : analysis.runs[hovered]) ?? latest
  const follow = (state: { isTooltipActive: boolean; activeTooltipIndex?: number | string | null }) =>
    setHovered(state.isTooltipActive && state.activeTooltipIndex != null ? Number(state.activeTooltipIndex) : null)
  const shown = analysis.chances.get(shownRun.id)?.get(focus)
  const name = players.find(p => p.user_id === focus)?.display_name ?? ''

  return (
    <section className="mt-20">
      <SectionHeading title={t('chances')} caption={t('chancesCaption', { date: date(latest.created_at), played: latest.matches_played })}>
        <NativeSelect variant="pill" aria-label={t('chancesPlayer')} value={focus} onChange={e => setChosen(e.target.value)} className="w-56">
          {players.map(p => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
        </NativeSelect>
      </SectionHeading>
      <div className="rounded-2xl border border-line bg-surface p-[clamp(16px,4vw,24px)]">
        {/* Follows the pointer and defaults to the latest run, so it works on touch too. */}
        <p className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-accent" />
            {shown
              ? t('expected', { name, win: percent(shown.p_win), top3: percent(shown.p_top3), points: points(Math.round(shown.expected_points)) })
              : `${name}: –`}
          </span>
          <span className="font-mono text-xs text-ink-3">{date(shownRun.created_at)}</span>
        </p>
        <ChartContainer config={{}} className="block aspect-auto h-[clamp(240px,36vw,340px)] w-full">
          <LineChart data={data} margin={{ top: 8, right: 24, bottom: 0, left: 0 }} onMouseMove={follow} onTouchMove={follow} onTouchStart={follow} onMouseLeave={() => setHovered(null)}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={day} tickLine={false} axisLine={false} tickMargin={8} minTickGap={48} />
            <YAxis domain={[0, 'auto']} tickFormatter={(v: number) => percent(v)} tickLine={false} axisLine={false} width={52} />
            {/* Draws the cursor only; the readout above shows the values. */}
            <ChartTooltip cursor={{ stroke: 'var(--line-strong)' }} content={() => null} />
            {players.filter(p => p.user_id !== focus).map(p => (
              <Line key={p.user_id} dataKey={p.user_id} type="linear" stroke="var(--series-muted)" strokeWidth={1.25} dot={data.length === 1} activeDot={false} isAnimationActive={false} />
            ))}
            <Line key={focus} dataKey={focus} type="linear" stroke="var(--accent)" strokeWidth={2.5} dot={data.length === 1} isAnimationActive={!reduced} animationDuration={1200} animationEasing="ease-out" />
          </LineChart>
        </ChartContainer>
      </div>
    </section>
  )
}
