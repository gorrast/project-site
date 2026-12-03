import type { BonusText } from '@/lib/tips/types'

// Answer type, tolerance and the correct answer are in tips.bonus_questions (plan, decision I).
export const bonusQuestions: Record<string, BonusText> = {
  sweden_goals: {
    text: 'How many goals will Sweden score?',
    hint: 'World Cup 2023: 14. Shootout goals do not count.',
  },
  top_scoring_team: {
    text: 'Which team will score the most goals?',
    hint: 'If several teams tie, each of them is correct. World Cup 2023: Spain (18).',
  },
  top_scorer_goals: {
    text: 'How many goals will the top scorer get?',
    hint: 'World Cup 2023: 5.',
  },
  late_decided_matches: {
    text: 'How many matches are decided after 85:00?',
    hint: 'Every match where the state at 85:00 (home lead, level or away lead) differs from the final outcome, extra time and penalties included. World Cup 2023: 7 of 64.',
  },
  group_matches_5plus_goals: {
    text: 'How many group matches have 5 goals or more?',
    hint: 'World Cup 2023: 10 of 48.',
  },
  lowest_rank_in_qf: {
    text: 'What is the FIFA ranking of the lowest-ranked quarter-finalist?',
    hint: 'Answer with a position. The rankings are the ones shown next to the teams here. World Cup 2023: 25 (Colombia).',
  },
  last_match_4plus_goals: {
    text: 'Which match is the last one with four goals or more?',
    hint: 'Extra time counts, shootouts do not. World Cup 2023: a semi-final.',
    choices: [
      { value: 'final', label: 'The final' },
      { value: 'bronze', label: 'The third-place match' },
      { value: 'sf', label: 'A semi-final' },
      { value: 'qf', label: 'A quarter-final' },
      { value: 'earlier_or_none', label: 'An earlier one or none' },
    ],
  },
}
