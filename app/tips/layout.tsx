import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { TipsBar } from '@/components/tips/TipsBar'
import { LANG_COOKIE } from '@/lib/tips/lang'
import { LangProvider } from '@/lib/tips/i18n'

export const metadata: Metadata = {
  title: 'Tips',
}

export default async function TipsLayout({ children }: { children: React.ReactNode }) {
  const lang = (await cookies()).get(LANG_COOKIE)?.value === 'en' ? 'en' : 'sv'
  return (
    <div data-project="tips">
      <LangProvider initial={lang}>
        <TipsBar />
        {children}
      </LangProvider>
    </div>
  )
}
