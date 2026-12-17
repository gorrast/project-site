'use client'

import { useRef, useState, type FocusEvent } from 'react'
import { X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { MAX_PEOPLE } from '@/lib/playpilot/compare'
import { cn } from '@/lib/utils'

interface Field {
  id: number
  name: string
}

/** Keeps at least two fields, and an empty one at the end while there's room for another person. */
function withSpare(fields: Field[]): Field[] {
  const next = [...fields]
  const add = () => next.push({ id: Math.max(-1, ...next.map(f => f.id)) + 1, name: '' })
  while (next.length < 2) add()
  if (next[next.length - 1].name.trim() && next.length < MAX_PEOPLE) add()
  return next
}

/**
 * A row of username fields that grows by itself: typing in the last one adds the next, so Tab
 * always has somewhere to go. Emptying a field removes that person.
 */
export default function UsernameFields({ initial, onChange, onRemove }: {
  initial: string[]
  onChange: (names: string[]) => void
  /** Someone was taken out with the button, or by emptying their field and leaving it. */
  onRemove: (name: string) => void
}) {
  const [fields, setFields] = useState(() => withSpare(initial.map((name, id) => ({ id, name }))))
  const inputs = useRef(new Map<number, HTMLInputElement>())
  const nameOnFocus = useRef('')

  function update(next: Field[]) {
    const spared = withSpare(next)
    setFields(spared)
    onChange(spared.map(f => f.name))
  }

  function remove(index: number) {
    // Focus moves to the next person, since the button that had it disappears.
    const neighbour = fields[index + 1] ?? fields[index - 1]
    update(fields.filter((_, i) => i !== index))
    onRemove(fields[index].name)
    if (neighbour) inputs.current.get(neighbour.id)?.focus()
  }

  // Waits until focus leaves the whole group; closing a gap earlier would move fields while tabbing.
  function handleBlur(event: FocusEvent<HTMLFieldSetElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return
    const filled = fields.filter(f => f.name.trim())
    if (filled.length > 0) update(filled)
  }

  return (
    <fieldset className="w-full min-w-0" onBlur={handleBlur} aria-describedby="playpilot-usernames-hint">
      <legend className="mb-2 text-[13px] font-medium">PlayPilot usernames</legend>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {fields.map(({ id, name }, i) => {
          const spare = i > 0 && !name
          return (
            <div key={id} className="relative">
              <Input
                ref={el => {
                  if (el) inputs.current.set(id, el)
                  else inputs.current.delete(id)
                }}
                type="text"
                value={name}
                onChange={e => update(fields.map(f => (f.id === id ? { ...f, name: e.target.value } : f)))}
                onFocus={() => { nameOnFocus.current = name }}
                onBlur={() => { if (!name.trim() && nameOnFocus.current) onRemove(nameOnFocus.current) }}
                aria-label={`Username ${i + 1}`}
                placeholder={i === 0 ? 'Your username' : 'Add someone'}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                className={cn('pr-9', spare && 'border-dashed bg-transparent focus-visible:border-solid')}
              />
              {name && (
                <button
                  type="button"
                  // Out of the tab order so Tab goes straight to the next username; emptying the field does the same.
                  tabIndex={-1}
                  onClick={() => remove(i)}
                  aria-label={`Remove ${name}`}
                  className="absolute inset-y-0 right-0 inline-flex w-9 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <p id="playpilot-usernames-hint" className="mt-2 text-[13px] text-ink-3">
        One shows that person&apos;s ratings, up to {MAX_PEOPLE} are compared. Tab moves to the next, Enter starts.
      </p>
    </fieldset>
  )
}
