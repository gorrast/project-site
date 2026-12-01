'use client'

import { useId, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useT } from '@/lib/tips/i18n'
import { cn } from '@/lib/utils'

export const CARD = 'rounded-2xl border border-line bg-surface p-[clamp(16px,4vw,24px)]'
export const CONTAINER = 'mx-auto w-full max-w-[1200px] px-[clamp(16px,5vw,40px)]'

export function Field({ label, hint, ...props }: React.ComponentProps<'input'> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-2">{label}</label>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
      {hint && <span id={`${id}-hint`} className="text-xs text-ink-3">{hint}</span>}
    </div>
  )
}

export function Notice({ kind, children }: { kind: 'error' | 'success' | 'info'; children: ReactNode }) {
  const style = {
    error: 'bg-[color-mix(in_srgb,var(--neg)_12%,transparent)] text-neg',
    success: 'bg-[color-mix(in_srgb,var(--pos)_12%,transparent)] text-pos',
    info: 'bg-surface-2 text-ink-2',
  }
  return <div role={kind === 'error' ? 'alert' : 'status'} className={cn('rounded-[10px] px-3.5 py-3 text-[13px]', style[kind])}>{children}</div>
}

/** Centred 400px card (DESIGN.md › Admin / login). */
export function CenterCard({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  return (
    <div className="flex justify-center px-4 py-12">
      <div className="w-full max-w-[400px] rounded-2xl border border-line bg-surface p-[clamp(16px,4vw,24px)]">
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        {lead && <p className="mt-2 text-sm text-ink-2">{lead}</p>}
        {children && <div className="mt-6 flex flex-col gap-4">{children}</div>}
      </div>
    </div>
  )
}

/** What to show while useLoad has nothing yet, or when it failed. */
export function LoadState({ failed, reload }: { failed: boolean; reload: () => void }) {
  const { t } = useT()
  if (!failed) return <p className="py-12 text-sm text-ink-3">{t('loading')}</p>
  return (
    <div className="flex flex-col items-start gap-3 py-12">
      <p role="alert" className="text-sm text-neg">{t('loadError')}</p>
      <Button variant="secondary" onClick={reload}>{t('retry')}</Button>
    </div>
  )
}
