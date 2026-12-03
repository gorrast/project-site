import type { Metadata } from 'next'
import { TipsBar } from '@/components/tips/TipsBar'
import { TipsSessionGuard } from '@/components/tips/TipsSessionGuard'

export const metadata: Metadata = {
  title: 'Tips',
}

export default function TipsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-project="tips">
      <TipsBar />
      <TipsSessionGuard>{children}</TipsSessionGuard>
    </div>
  )
}
