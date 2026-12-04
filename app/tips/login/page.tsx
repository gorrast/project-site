import { Suspense } from 'react'
import { AuthForm } from '@/components/tips/AuthForm'

export default function Page() {
  return (
    <div data-project="home">
      <Suspense>
        <AuthForm />
      </Suspense>
    </div>
  )
}
