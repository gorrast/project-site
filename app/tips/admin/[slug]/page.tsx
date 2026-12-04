import { TipsAdmin } from '@/components/tips/admin/TipsAdmin'

export default async function Page({ params }: PageProps<'/tips/admin/[slug]'>) {
  const { slug } = await params
  return (
    <div data-project="home" className="mx-auto w-full max-w-[1200px] px-[clamp(16px,5vw,40px)] pb-[120px]">
      <TipsAdmin slug={slug} />
    </div>
  )
}
