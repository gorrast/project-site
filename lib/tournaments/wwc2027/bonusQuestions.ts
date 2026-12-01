import type { BonusText } from '@/lib/tips/types'

// Answer type, tolerance and the correct answer are in tips.bonus_questions (plan, decision I).
export const bonusQuestions: Record<string, BonusText> = {
  sweden_goals: {
    text: { sv: 'Hur många mål gör Sverige?', en: 'How many goals will Sweden score?' },
    hint: { sv: 'VM 2023: 14. Mål på straffläggning räknas inte.', en: 'World Cup 2023: 14. Shootout goals do not count.' },
  },
  top_scoring_team: {
    text: { sv: 'Vilket lag gör flest mål?', en: 'Which team will score the most goals?' },
    hint: { sv: 'Om flera lag delar på flest mål ger alla rätt. VM 2023: Spanien (18).', en: 'If several teams tie, each of them is correct. World Cup 2023: Spain (18).' },
  },
  top_scorer_goals: {
    text: { sv: 'Hur många mål gör skyttedrottningen?', en: 'How many goals will the top scorer get?' },
    hint: { sv: 'VM 2023: 5.', en: 'World Cup 2023: 5.' },
  },
  late_decided_matches: {
    text: { sv: 'Hur många matcher avgörs efter 85:00?', en: 'How many matches are decided after 85:00?' },
    hint: {
      sv: 'Alla matcher där ställningen (hemmaledning, oavgjort eller bortaledning) vid 85:00 skiljer sig från slutresultatet, inklusive förlängning och straffar. VM 2023: 7 av 64.',
      en: 'Every match where the state at 85:00 (home lead, level or away lead) differs from the final outcome, extra time and penalties included. World Cup 2023: 7 of 64.',
    },
  },
  group_matches_5plus_goals: {
    text: { sv: 'I hur många gruppspelsmatcher görs 5 mål eller fler?', en: 'How many group matches have 5 goals or more?' },
    hint: { sv: 'VM 2023: 10 av 48.', en: 'World Cup 2023: 10 of 48.' },
  },
  lowest_rank_in_qf: {
    text: {
      sv: 'Vilken FIFA-ranking har det lägst rankade laget i kvartsfinal?',
      en: 'What is the FIFA ranking of the lowest-ranked quarter-finalist?',
    },
    hint: { sv: 'Svara med en placering. Rankingen är den som visas vid lagen här. VM 2023: 25 (Colombia).', en: 'Answer with a position. The rankings are the ones shown next to the teams here. World Cup 2023: 25 (Colombia).' },
  },
  last_match_4plus_goals: {
    text: { sv: 'Vilken match blir den sista med fyra mål eller fler?', en: 'Which match is the last one with four goals or more?' },
    hint: { sv: 'Förlängning räknas, straffläggning inte. VM 2023: en semifinal.', en: 'Extra time counts, shootouts do not. World Cup 2023: a semi-final.' },
    choices: [
      { value: 'final', label: { sv: 'Finalen', en: 'The final' } },
      { value: 'bronze', label: { sv: 'Bronsmatchen', en: 'The third-place match' } },
      { value: 'sf', label: { sv: 'En semifinal', en: 'A semi-final' } },
      { value: 'qf', label: { sv: 'En kvartsfinal', en: 'A quarter-final' } },
      { value: 'earlier_or_none', label: { sv: 'Någon tidigare eller ingen', en: 'An earlier one or none' } },
    ],
  },
}
