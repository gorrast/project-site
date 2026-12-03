import type { Metadata } from 'next'
import { TipsBar } from '@/components/tips/TipsBar'

export const metadata: Metadata = {
  title: 'Tips',
}

export default function TipsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-project="tips">
      <TipsBar />
      {children}
    </div>
  )
}
