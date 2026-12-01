export type Lang = 'sv' | 'en'
export type Text = Record<Lang, string>

export interface Tournament {
  id: number
  slug: string
  name: string
  status: 'draft' | 'active' | 'archived'
  prediction_deadline: string
  advance_per_group: number
  best_thirds: number
  has_third_place_match: boolean
}

export type Stage = 'r32' | 'r16' | 'qf' | 'sf' | 'final' | 'bronze' | 'champion'

export interface StageConfig {
  stage: Stage
  sort_order: number
  slots: number
  multiplier: number
}

export interface Team {
  id: number
  code: string
  name_sv: string
  name_en: string
  group_letter: string
  fifa_rank: number | null
}

export interface Match {
  id: number
  match_no: number
  stage: 'group' | 'r32' | 'r16' | 'qf' | 'sf' | 'bronze' | 'final'
  group_letter: string | null
  kickoff: string
  home_team_id: number | null
  away_team_id: number | null
  home_source: string | null
  away_source: string | null
  home_score: number | null
  away_score: number | null
  home_pens: number | null
  away_pens: number | null
  late_decided: boolean | null
  result_locked: boolean
}

export interface BonusQuestion {
  question_key: string
  answer_type: 'number' | 'team' | 'choice'
  sort_order: number
  active: boolean
  correct_number: number | null
  correct_teams: number[] | null
  correct_choices: string[] | null
}

export interface BonusText {
  text: Text
  hint?: Text
  choices?: { value: string; label: Text }[]
}

export type MatchPick = '1' | 'X' | '2'

export interface BonusAnswer {
  answer_number: number | null
  answer_team_id: number | null
  answer_choice: string | null
}

export interface Picks {
  matches: Record<number, MatchPick>
  stages: Partial<Record<Stage, number[]>>
  bonus: Record<string, BonusAnswer>
}

/** Points per scoring pick. A pick that is missing here scored nothing. */
export interface Points {
  matches: Record<number, number>
  stages: Partial<Record<Stage, Record<number, number>>>
  bonus: Record<string, number>
  medal: number
}

export interface LeaderboardRow {
  user_id: string
  display_name: string
  match_points: number
  advancement_points: number
  bonus_points: number
  medal_points: number
  total: number
  rank: number
}

export interface CareerRow {
  user_id: string
  display_name: string
  appearances: number
  gold: number
  silver: number
  bronze: number
  best_finish: number
}

export interface Participant {
  user_id: string
  display_name: string
}

export interface Post {
  id: number
  user_id: string
  parent_id: number | null
  body: string
  created_at: string
}

export interface SimulationRun {
  id: number
  created_at: string
  matches_played: number
  odds_fetched_at: string | null
}

export interface Chance {
  user_id: string
  p_win: number
  p_top3: number
  expected_points: number
}
