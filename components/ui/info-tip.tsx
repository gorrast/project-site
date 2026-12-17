'use client'

import type { ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Info } from 'lucide-react'

/** A small "i" that explains what's beside it: on hover with a mouse, on tap or Enter otherwise. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={120}
        aria-label={label}
        // The ::after makes the tap area 44px without moving anything.
        className="relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-3 after:absolute after:-inset-2.5 hover:text-ink data-popup-open:text-ink"
      >
        <Info className="size-4" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={16} className="z-50">
          <Popover.Popup className="flex max-h-[min(420px,var(--available-height))] w-[340px] max-w-[calc(100vw-32px)] flex-col gap-2 overflow-y-auto rounded-xl border border-line-strong bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-2 shadow-(--shadow-pop) outline-hidden">
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
