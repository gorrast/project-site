import type { PlayPilotRatingsResponse } from '@/components/playpilot/types'
import type { ResolveProfileRetryInfo } from './resolveProfile'

/** Reads the ratings route's event stream until the profile arrives. Runs in the browser. */
export async function loadProfile(
  username: string,
  { signal, onRetry }: { signal: AbortSignal; onRetry: (info: ResolveProfileRetryInfo) => void }
): Promise<PlayPilotRatingsResponse> {
  const res = await fetch(`/api/playpilot/ratings?username=${encodeURIComponent(username)}`, { signal })
  if (!res.body) throw new Error('Failed to fetch ratings')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let separatorIndex = buffer.indexOf('\n\n')
    while (separatorIndex !== -1) {
      const rawEvent = buffer.slice(0, separatorIndex)
      buffer = buffer.slice(separatorIndex + 2)
      separatorIndex = buffer.indexOf('\n\n')

      if (!rawEvent.startsWith('data: ')) continue
      const event = JSON.parse(rawEvent.slice('data: '.length))

      if (event.type === 'retry') onRetry(event)
      else if (event.type === 'done') return event as PlayPilotRatingsResponse
      else if (event.type === 'error') throw new Error(event.error)
    }
  }
  throw new Error('The connection closed before the ratings arrived')
}
