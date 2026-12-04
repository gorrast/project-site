'use client'

import { RevealHeading } from '@/components/ui/Motion'
import { useLoad } from '@/lib/tips/hooks'
import { fetchCareer } from '@/lib/tips/queries'
import { useT } from '@/lib/tips/text'
import { CareerTable } from './CareerTable'
import { CONTAINER, LoadState } from './ui'

export function AllTimeStats() {
  const { t } = useT()
  const { data, failed, reload } = useLoad('career', fetchCareer)
  return (
    <div className={`${CONTAINER} pb-[120px]`}>
      <section className="flex flex-col gap-4 pt-[clamp(40px,8vw,72px)] pb-12">
        <RevealHeading as="h1" className="text-[clamp(40px,9vw,60px)] leading-none font-semibold tracking-[-0.035em]">
          {t('career')}
        </RevealHeading>
        <p className="max-w-[640px] text-lg leading-[1.6] text-ink-2">{t('careerCaption')}</p>
      </section>
      {data ? <CareerTable rows={data} /> : <LoadState failed={failed} reload={reload} />}
    </div>
  )
}
