'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useSession } from '@/lib/tips/hooks'

// Sign-in pages, the email link page and the admin panel (its own login) stay open.
const OPEN = /^\/tips\/(login|auth\/.*|[^/]+\/admin)$/

/** Sends visitors who are not signed in to /tips/login and back here afterwards. */
export function TipsSessionGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const session = useSession()
  const open = OPEN.test(pathname)

  useEffect(() => {
    if (!open && session === null) router.replace(`/tips/login?next=${encodeURIComponent(pathname)}`)
  }, [open, session, pathname, router])

  return open || session ? children : null
}
