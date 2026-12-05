import type { Match } from './types'

// shortcut: the round of 16 is "R"; a format with a round of 32 gets "R32-1" there, which reads oddly
// next to "R1". Revisit with the 48-team format (see the bracket guidance in TIPS_MASTER_PLAN.md).
const PREFIX: Partial<Record<Match['stage'], string>> = { group: 'G', r32: 'R32-', r16: 'R', qf: 'Q', sf: 'S' }

/** Short names for matches, by match number: G1–G48, R1–R8, Q1–Q4, S1–S2, Third place, Final. Numbered
 *  within each round in match-number order. */
export function matchCodes(matches: Pick<Match, 'match_no' | 'stage'>[]): Map<number, string> {
  const codes = new Map<number, string>()
  const seen: Partial<Record<Match['stage'], number>> = {}
  for (const m of [...matches].sort((a, b) => a.match_no - b.match_no)) {
    if (m.stage === 'final') codes.set(m.match_no, 'Final')
    else if (m.stage === 'bronze') codes.set(m.match_no, 'Third place')
    else {
      seen[m.stage] = (seen[m.stage] ?? 0) + 1
      codes.set(m.match_no, `${PREFIX[m.stage]}${seen[m.stage]}`)
    }
  }
  return codes
}
