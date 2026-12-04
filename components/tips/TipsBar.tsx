'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { useSession } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { cn } from '@/lib/utils'
import { CONTAINER } from './ui'

/** The tips menu, above every tips page. */
export function TipsBar() {
  const { t } = useT()
  const pathname = usePathname()
  const router = useRouter()
  const session = useSession()
  const link = 'rounded-full px-3 py-2 text-sm whitespace-nowrap text-ink-2 transition-colors hover:bg-surface-2'
  const nav = (href: string, label: string) => (
    <Link href={href} aria-current={pathname === href ? 'page' : undefined} className={cn(link, pathname === href && 'bg-surface-2 text-ink')}>
      {label}
    </Link>
  )
  const signOut = async () => {
    await createSupabaseBrowserClient().auth.signOut({ scope: 'local' })
    router.replace('/tips/login')
  }
  return (
    <nav aria-label="Tips" className={`${CONTAINER} flex flex-wrap items-center gap-1 pt-3`}>
      {session && (
        <>
          {nav('/tips', t('home'))}
          {nav('/tips/stats', t('career'))}
          {/* Only a shortcut: the admin page and its API check the role themselves. */}
          {['tips_admin', 'god'].some(r => (session.user.app_metadata?.roles ?? []).includes(r)) && nav('/tips/admin', t('admin'))}
          <span className="flex-1" />
          {nav('/tips/account', t('account'))}
          <button type="button" onClick={signOut} className={cn(link, 'cursor-pointer')}>{t('signOut')}</button>
        </>
      )}
    </nav>
  )
}
