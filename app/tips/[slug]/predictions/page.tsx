import { Suspense } from 'react'
import { PredictionsForm } from '@/components/tips/PredictionsForm'

export default function Page() {
  return (
    <Suspense>
      <PredictionsForm />
    </Suspense>
  )
}
