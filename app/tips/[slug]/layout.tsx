import { TournamentShell } from '@/components/tips/TournamentShell'

export default async function TournamentLayout({ children, params }: LayoutProps<'/tips/[slug]'>) {
  const { slug } = await params
  return <TournamentShell slug={slug}>{children}</TournamentShell>
}
