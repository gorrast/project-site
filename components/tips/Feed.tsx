'use client'

import { useId, useState } from 'react'
import { Heart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLoad } from '@/lib/tips/hooks'
import { useT } from '@/lib/tips/text'
import { addPost, deletePost, fetchFeed, likePost, unlikePost } from '@/lib/tips/queries'
import type { Post } from '@/lib/tips/types'
import { cn } from '@/lib/utils'
import { TipsAuthGate } from './TipsAuthGate'
import { useTournament } from './TournamentShell'
import { LoadState, Notice } from './ui'

function Composer({ label, action, onSubmit }: { label: string; action: string; onSubmit: (body: string) => Promise<boolean> }) {
  const id = useId()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    if (await onSubmit(body.trim())) setBody('')
    setBusy(false)
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-2">{label}</label>
      <textarea
        id={id}
        value={body}
        onChange={e => setBody(e.target.value)}
        maxLength={2000}
        rows={2}
        required
        className="w-full rounded-[10px] border border-line-strong bg-page px-3.5 py-2.5 text-sm text-ink outline-hidden focus-visible:border-accent"
      />
      <Button type="submit" variant="secondary" size="sm" className="self-start" disabled={busy || !body.trim()}>{action}</Button>
    </form>
  )
}

function FeedList({ userId, participant }: { userId: string; participant: boolean }) {
  const { t, date } = useT()
  const { tournament } = useTournament()
  const { data, failed, reload } = useLoad(`${tournament.id}`, () => fetchFeed(tournament.id))
  const [replyTo, setReplyTo] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const canWrite = participant && tournament.status === 'active'

  async function run(action: () => Promise<void>): Promise<boolean> {
    setError(false)
    try {
      await action()
      reload()
      return true
    } catch (e) {
      console.error(e)
      setError(true)
      return false
    }
  }

  if (!data) return <LoadState failed={failed} reload={reload} />
  const roots = data.posts.filter(p => p.parent_id === null)

  const entry = (post: Post) => {
    const likes = data.likes[post.id] ?? []
    const mine = likes.includes(userId)
    return (
      <>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-sm font-medium">{data.names[post.user_id]}</span>
          <time dateTime={post.created_at} className="text-xs text-ink-3">{date(post.created_at)}</time>
        </div>
        <p className="mt-1 text-[15px] break-words whitespace-pre-wrap text-ink-2">{post.body}</p>
        <div className="mt-1 -ml-2.5 flex flex-wrap items-center">
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={mine}
            aria-label={`${t(mine ? 'unlike' : 'like')} (${likes.length})`}
            disabled={!canWrite}
            onClick={() => run(() => (mine ? unlikePost(post.id, userId) : likePost(post.id, userId)))}
          >
            <Heart className={cn(mine && 'fill-current text-accent-text')} />
            {likes.length > 0 && <span className="font-mono">{likes.length}</span>}
          </Button>
          {canWrite && post.parent_id === null && (
            <Button variant="ghost" size="xs" onClick={() => setReplyTo(replyTo === post.id ? null : post.id)}>{t('reply')}</Button>
          )}
          {post.user_id === userId && <Button variant="ghost" size="xs" onClick={() => run(() => deletePost(post.id))}>{t('delete')}</Button>}
        </div>
      </>
    )
  }

  return (
    <div className="flex max-w-[640px] flex-col gap-6">
      {canWrite ? (
        <Composer label={t('writePost')} action={t('post')} onSubmit={body => run(() => addPost(tournament.id, userId, body, null))} />
      ) : (
        <p className="text-sm text-ink-3">{t('readOnlyFeed')}</p>
      )}
      {error && <Notice kind="error">{t('postError')}</Notice>}
      {roots.length === 0 && <p className="text-sm text-ink-3">{t('noPosts')}</p>}
      <ul className="flex flex-col gap-4">
        {roots.map(post => (
          <li key={post.id} className="rounded-2xl border border-line bg-surface p-5">
            {entry(post)}
            <ul className="flex flex-col">
              {data.posts.filter(p => p.parent_id === post.id).reverse().map(reply => (
                <li key={reply.id} className="mt-4 border-t border-line pt-4 pl-5">{entry(reply)}</li>
              ))}
            </ul>
            {replyTo === post.id && (
              <div className="mt-4 border-t border-line pt-4 pl-5">
                <Composer
                  label={t('reply')}
                  action={t('reply')}
                  onSubmit={async body => {
                    const ok = await run(() => addPost(tournament.id, userId, body, post.id))
                    if (ok) setReplyTo(null)
                    return ok
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Feed() {
  return <TipsAuthGate allowOutsiders>{({ userId, participant }) => <FeedList userId={userId} participant={participant} />}</TipsAuthGate>
}
