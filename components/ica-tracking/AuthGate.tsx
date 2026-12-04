'use client'

import { AdminGate } from '@/components/AdminGate'

export function AuthGate({ children }: { children: React.ReactNode }) {
  return <AdminGate eyebrow="ICA · Hugo & Benjamin" role="kivra_admin">{() => children}</AdminGate>
}
