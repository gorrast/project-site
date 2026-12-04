import { Suspense } from 'react'
import { AccountForm } from '@/components/tips/AccountForm'

export default function Page() {
  return (
    <div data-project="home">
      <Suspense>
        <AccountForm />
      </Suspense>
    </div>
  )
}
