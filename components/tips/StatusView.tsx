'use client'

import { useState } from 'react'
import { Segmented } from '@/components/ui/segmented'
import { useT } from '@/lib/tips/i18n'
import { Bracket } from './Bracket'
import { GroupTables } from './GroupTables'
import { useTournament } from './TournamentShell'

export function StatusView() {
  const { t } = useT()
  const { matches } = useTournament()
  const groupsDone = matches.every(m => m.stage !== 'group' || m.home_score !== null)
  const [view, setView] = useState<'groups' | 'bracket'>(groupsDone ? 'bracket' : 'groups')
  return (
    <>
      <Segmented
        label={t('statusView')}
        className="mb-6"
        value={view}
        onChange={setView}
        options={[{ value: 'groups', label: t('groups') }, { value: 'bracket', label: t('bracket') }]}
      />
      {view === 'groups' ? <GroupTables /> : <Bracket />}
    </>
  )
}
