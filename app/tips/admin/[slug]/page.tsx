import { TipsAdmin } from '@/components/tips/admin/TipsAdmin'

export default async function Page({ params }: PageProps<'/tips/[slug]/admin'>) {
  const { slug } = await params
  return (
    <div data-project="home">
      <TipsAdmin slug={slug} />
    </div>
  )
}
