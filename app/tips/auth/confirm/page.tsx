import { Suspense } from 'react'
import { ConfirmLink } from '@/components/tips/ConfirmLink'

export default function Page() {
  return (
    <div data-project="home">
      <Suspense>
        <ConfirmLink />
      </Suspense>
    </div>
  )
}
