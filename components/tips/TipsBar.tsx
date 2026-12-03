'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { CONTAINER } from './ui'

/** Sign-in or account link, above every tips page. */
export function TipsBar() {
  const { t } = useT()
  const pathname = usePathname()
  const session = useSession()
  const link = 'rounded-full px-3 py-2 text-sm whitespace-nowrap text-ink-2 transition-colors hover:bg-surface-2'
  return (
    <div className={`${CONTAINER} flex items-center justify-end gap-2 pt-3`}>
      {session === null && <Link href={`/tips/login?next=${encodeURIComponent(pathname)}`} className={link}>{t('signIn')}</Link>}
      {session && <Link href="/tips/account" className={link}>{t('account')}</Link>}
    </div>
  )
}
