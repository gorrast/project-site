'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Segmented } from '@/components/ui/segmented'
import { useSession } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/i18n'
import { CONTAINER } from './ui'

/** Language switch and account link, above every tips page. */
export function TipsBar() {
  const { t, lang, setLang } = useT()
  const pathname = usePathname()
  const session = useSession()
  const link = 'rounded-full px-3 py-2 text-sm whitespace-nowrap text-ink-2 transition-colors hover:bg-surface-2'
  return (
    <div className={`${CONTAINER} flex items-center justify-end gap-2 pt-3`}>
      {session === null && <Link href={`/tips/login?next=${encodeURIComponent(pathname)}`} className={link}>{t('signIn')}</Link>}
      {session && <Link href="/tips/account" className={link}>{t('account')}</Link>}
      <Segmented
        label={t('language')}
        size="sm"
        value={lang}
        onChange={setLang}
        options={[{ value: 'sv', label: 'SV' }, { value: 'en', label: 'EN' }]}
      />
    </div>
  )
}
