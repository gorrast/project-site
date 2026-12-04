import { Suspense } from 'react'
import { AuthForm } from '@/components/tips/AuthForm'

export default function Page() {
  return (
    // The tips colour, unlike the other sign-in pages (DESIGN.md › Admin / login).
    <div data-project="tips">
      <Suspense>
        <AuthForm />
      </Suspense>
    </div>
  )
}
