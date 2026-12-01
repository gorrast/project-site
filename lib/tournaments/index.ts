import type { BonusText } from '@/lib/tips/types'
import { bonusQuestions as wwc2027 } from './wwc2027/bonusQuestions'

const BONUS_TEXTS: Record<string, Record<string, BonusText>> = { wwc2027, test2023: wwc2027 }

export function bonusText(slug: string, key: string): BonusText {
  return BONUS_TEXTS[slug]?.[key] ?? { text: { sv: key, en: key } }
}
