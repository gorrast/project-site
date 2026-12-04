import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import type {
  BonusAnswer, BonusQuestion, CareerRow, Chance, LeaderboardRow, Match, MatchPick, Participant, Picks, Points, Post,
  SimulationRun, Stage, StageConfig, Team, Tournament,
} from './types'

// Everything here runs in the browser with the visitor's own session: RLS decides what comes back
// and what can be written. Admin actions go through /api/tips/admin instead.
const db = () => createSupabaseBrowserClient().schema('tips')

async function rows<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await query
  if (error) throw error
  return data as T[]
}

/** RLS hides rows from update and delete instead of raising, so "nothing happened" is an error too. */
async function changed(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<void> {
  if ((await rows(query)).length === 0) throw new Error('Nothing was saved')
}

export const fetchTournaments = () =>
  rows<Tournament>(db().from('tournaments').select('*').order('prediction_deadline', { ascending: false }))

export interface HistoryRow {
  tournament_id: number
  user_id: string
  final_rank: number
  final_points: number
}

// shortcut: reads every archived standing; fine for one group of friends, filter by tournament if it grows.
export const fetchHistory = () =>
  rows<HistoryRow>(db().from('tournament_history').select('tournament_id, user_id, final_rank, final_points'))

export async function fetchCareer(): Promise<CareerRow[]> {
  const career = await rows<CareerRow>(db().from('career').select('*'))
  return career.sort(
    (a, b) =>
      b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze || a.best_finish - b.best_finish ||
      a.display_name.localeCompare(b.display_name, 'sv')
  )
}

export interface TournamentData {
  tournament: Tournament
  stages: StageConfig[]
  teams: Team[]
  matches: Match[]
  questions: BonusQuestion[]
}

/** null when the tournament does not exist or is still a draft. */
export async function fetchTournament(slug: string): Promise<TournamentData | null> {
  const [tournament] = await rows<Tournament>(db().from('tournaments').select('*').eq('slug', slug))
  if (!tournament) return null
  const of = (table: string) => db().from(table).select('*').eq('tournament_id', tournament.id)
  type Entry = { team_id: number; group_letter: string; fifa_rank: number | null }
  const [stages, entries, matches, questions] = await Promise.all([
    rows<StageConfig>(of('tournament_stages').order('sort_order')),
    rows<Entry>(of('tournament_teams').order('group_letter').order('fifa_rank')),
    rows<Match>(of('matches').order('kickoff').order('match_no')),
    rows<BonusQuestion>(of('bonus_questions').order('sort_order')),
  ])
  const names = await rows<Pick<Team, 'id' | 'code' | 'name'>>(
    db().from('teams').select('*').in('id', entries.map(e => e.team_id))
  )
  const byId = new Map(names.map(n => [n.id, n]))
  const teams = entries.map(e => ({ ...byId.get(e.team_id)!, group_letter: e.group_letter, fifa_rank: e.fifa_rank }))
  return { tournament, stages, teams, matches, questions }
}

const fetchNames = (ids: string[]) =>
  rows<Participant>(db().from('profiles').select('user_id, display_name').in('user_id', ids))

export async function fetchParticipants(tournamentId: number): Promise<Participant[]> {
  const joined = await rows<{ user_id: string }>(
    db().from('tournament_participants').select('user_id').eq('tournament_id', tournamentId)
  )
  const people = await fetchNames(joined.map(p => p.user_id))
  return people.sort((a, b) => a.display_name.localeCompare(b.display_name, 'sv'))
}

export async function isParticipant(tournamentId: number, userId: string): Promise<boolean> {
  const found = await rows(
    db().from('tournament_participants').select('user_id').eq('tournament_id', tournamentId).eq('user_id', userId)
  )
  return found.length > 0
}

export async function joinTournament(slug: string, code: string): Promise<void> {
  const { error } = await db().rpc('join_tournament', { p_slug: slug, p_code: code })
  if (error) throw error
}

export const leaveTournament = (tournamentId: number, userId: string) =>
  changed(db().from('tournament_participants').delete().eq('tournament_id', tournamentId).eq('user_id', userId).select())

/** Picks made per participant, never the picks: readable before the deadline. */
export async function fetchPickCounts(tournamentId: number): Promise<Map<string, number>> {
  const counts = await rows<{ user_id: string; picks: number }>(db().rpc('pick_counts', { p_tournament_id: tournamentId }))
  return new Map(counts.map(c => [c.user_id, Number(c.picks)]))
}

/** Picks made and picks needed in each tournament the signed-in player has joined. */
export async function fetchMyProgress(): Promise<Map<number, { picks: number; needed: number }>> {
  const progress = await rows<{ tournament_id: number; picks: number; needed: number }>(db().rpc('my_progress'))
  return new Map(progress.map(p => [p.tournament_id, { picks: Number(p.picks), needed: Number(p.needed) }]))
}

/** Rank before the latest matchday, by user id. Empty until there is movement to show. */
export async function fetchRankMoves(tournamentId: number): Promise<Map<string, number>> {
  const moves = await rows<{ user_id: string; previous_rank: number }>(
    db().from('rank_moves').select('user_id, previous_rank').eq('tournament_id', tournamentId)
  )
  return new Map(moves.map(m => [m.user_id, m.previous_rank]))
}

/** How many players made each pick. Under RLS only the caller's own until the deadline. */
export interface Split {
  matches: Record<number, Partial<Record<MatchPick, number>>>
  stages: Partial<Record<Stage, Record<number, number>>>
  /** everyone who has joined, the base for stage percentages */
  players: number
}

export async function fetchSplit(tournamentId: number, players: number): Promise<Split> {
  const [matches, stages] = await Promise.all([
    rows<{ match_id: number; pick: MatchPick; players: number }>(
      db().from('match_pick_split').select('match_id, pick, players').eq('tournament_id', tournamentId)
    ),
    rows<{ stage: Stage; team_id: number; players: number }>(
      db().from('stage_pick_split').select('stage, team_id, players').eq('tournament_id', tournamentId)
    ),
  ])
  const split: Split = { matches: {}, stages: {}, players }
  for (const m of matches) (split.matches[m.match_id] ??= {})[m.pick] = m.players
  for (const s of stages) (split.stages[s.stage] ??= {})[s.team_id] = s.players
  return split
}

export const fetchLeaderboard = (tournamentId: number) =>
  rows<LeaderboardRow>(
    db().from('leaderboard').select('*').eq('tournament_id', tournamentId).order('rank').order('display_name')
  )

/** Before the deadline there is nothing to rank: players in the order they joined, numbered from 1. */
export async function fetchJoinOrder(tournamentId: number): Promise<LeaderboardRow[]> {
  const [board, joined] = await Promise.all([
    fetchLeaderboard(tournamentId),
    rows<{ user_id: string }>(
      db().from('tournament_participants').select('user_id').eq('tournament_id', tournamentId).order('joined_at').order('user_id')
    ),
  ])
  const byId = new Map(board.map(r => [r.user_id, r]))
  return joined.flatMap(j => byId.get(j.user_id) ?? []).map((r, i) => ({ ...r, rank: i + 1 }))
}

// ─── Picks ───────────────────────────────────────────────────────────────────

export async function fetchPicks(tournamentId: number, userId: string): Promise<Picks> {
  const of = (table: string) => db().from(table).select('*').eq('tournament_id', tournamentId).eq('user_id', userId)
  const [matches, stages, bonus] = await Promise.all([
    rows<{ match_id: number; pick: MatchPick }>(of('predictions_match')),
    rows<{ stage: Stage; team_id: number }>(of('predictions_advancement')),
    rows<BonusAnswer & { question_key: string }>(of('predictions_bonus')),
  ])
  const picks: Picks = { matches: {}, stages: {}, bonus: {} }
  for (const m of matches) picks.matches[m.match_id] = m.pick
  for (const s of stages) (picks.stages[s.stage] ??= []).push(s.team_id)
  for (const b of bonus) picks.bonus[b.question_key] = b
  return picks
}

export async function fetchPoints(tournamentId: number, userId: string): Promise<Points> {
  const of = (view: string) => db().from(view).select('*').eq('tournament_id', tournamentId).eq('user_id', userId)
  const [matches, stages, bonus, medal] = await Promise.all([
    rows<{ match_id: number; points: number }>(of('v_match_points')),
    rows<{ stage: Stage; team_id: number; points: number }>(of('v_advancement_points')),
    rows<{ question_key: string; points: number | null }>(of('v_bonus_points')),
    rows<{ points: number }>(of('v_medal_points')),
  ])
  const points: Points = { matches: {}, stages: {}, bonus: {}, medal: medal[0]?.points ?? 0 }
  for (const m of matches) points.matches[m.match_id] = m.points
  for (const s of stages) (points.stages[s.stage] ??= {})[s.team_id] = s.points
  for (const b of bonus) points.bonus[b.question_key] = b.points ?? 0
  return points
}

export const saveMatchPick = (tournamentId: number, userId: string, matchId: number, pick: MatchPick) =>
  changed(
    db().from('predictions_match')
      .upsert({ tournament_id: tournamentId, user_id: userId, match_id: matchId, pick }, { onConflict: 'user_id,match_id' })
      .select()
  )

export const addStagePick = (tournamentId: number, userId: string, stage: Stage, teamId: number) =>
  changed(db().from('predictions_advancement').insert({ tournament_id: tournamentId, user_id: userId, stage, team_id: teamId }).select())

export const removeStagePick = (tournamentId: number, userId: string, stage: Stage, teamId: number) =>
  changed(
    db().from('predictions_advancement').delete()
      .eq('tournament_id', tournamentId).eq('user_id', userId).eq('stage', stage).eq('team_id', teamId).select()
  )

/** One update, so a one-slot stage never has two picks or none in between. */
export const replaceStagePick = (tournamentId: number, userId: string, stage: Stage, from: number, to: number) =>
  changed(
    db().from('predictions_advancement').update({ team_id: to })
      .eq('tournament_id', tournamentId).eq('user_id', userId).eq('stage', stage).eq('team_id', from).select()
  )

export const saveBonus = (tournamentId: number, userId: string, key: string, answer: BonusAnswer) =>
  changed(
    db().from('predictions_bonus')
      .upsert(
        {
          tournament_id: tournamentId, user_id: userId, question_key: key,
          answer_number: answer.answer_number, answer_team_id: answer.answer_team_id, answer_choice: answer.answer_choice,
        },
        { onConflict: 'tournament_id,user_id,question_key' }
      )
      .select()
  )

export const clearBonus = (tournamentId: number, userId: string, key: string) =>
  changed(
    db().from('predictions_bonus').delete()
      .eq('tournament_id', tournamentId).eq('user_id', userId).eq('question_key', key).select()
  )

// ─── Analysis (stage 2) ──────────────────────────────────────────────────────

export interface AnalysisData {
  /** oldest first */
  runs: SimulationRun[]
  /** run id → user id → chance */
  chances: Map<number, Map<string, Chance>>
}

const PAGE = 1000 // PostgREST's row limit

/** Empty before the first run, and also when the stage 2 tables have not been created yet. */
export async function fetchAnalysis(tournamentId: number): Promise<AnalysisData> {
  const runs = await rows<SimulationRun>(
    db().from('simulation_runs').select('*').eq('tournament_id', tournamentId).order('id', { ascending: false }).limit(200)
  ).catch((error: { code?: string }) => {
    // PGRST205 / 42P01: no such table
    if (error.code === 'PGRST205' || error.code === '42P01') return []
    throw error
  })
  runs.reverse()
  const chances = new Map<number, Map<string, Chance>>()
  if (runs.length === 0) return { runs, chances }
  for (let from = 0; ; from += PAGE) {
    const page = await rows<Chance & { run_id: number }>(
      db().from('simulation_results').select('*').in('run_id', runs.map(r => r.id)).order('run_id').order('user_id').range(from, from + PAGE - 1)
    )
    for (const c of page) {
      if (!chances.has(c.run_id)) chances.set(c.run_id, new Map())
      chances.get(c.run_id)!.set(c.user_id, c)
    }
    if (page.length < PAGE) break
  }
  return { runs, chances }
}

// ─── Feed ────────────────────────────────────────────────────────────────────

export interface FeedData {
  posts: Post[]
  names: Record<string, string>
  likes: Record<number, string[]>
}

export async function fetchFeed(tournamentId: number): Promise<FeedData> {
  // shortcut: the newest 500 posts and replies, add paging if a tournament gets that chatty.
  const posts = await rows<Post>(
    db().from('posts').select('*').eq('tournament_id', tournamentId).order('id', { ascending: false }).limit(500)
  )
  const [people, likes] = await Promise.all([
    fetchNames([...new Set(posts.map(p => p.user_id))]),
    // shortcut: PostgREST returns at most 1000 likes, count in SQL if that is ever reached.
    rows<{ post_id: number; user_id: string }>(db().from('post_likes').select('*').in('post_id', posts.map(p => p.id))),
  ])
  const byPost: Record<number, string[]> = {}
  for (const l of likes) (byPost[l.post_id] ??= []).push(l.user_id)
  return { posts, names: Object.fromEntries(people.map(p => [p.user_id, p.display_name])), likes: byPost }
}

export const addPost = (tournamentId: number, userId: string, body: string, parentId: number | null) =>
  changed(db().from('posts').insert({ tournament_id: tournamentId, user_id: userId, body, parent_id: parentId }).select())

export const deletePost = (id: number) => changed(db().from('posts').delete().eq('id', id).select())

export const likePost = (id: number, userId: string) =>
  changed(db().from('post_likes').insert({ post_id: id, user_id: userId }).select())

export const unlikePost = (id: number, userId: string) =>
  changed(db().from('post_likes').delete().eq('post_id', id).eq('user_id', userId).select())

// ─── Settings ────────────────────────────────────────────────────────────────

export async function fetchSignupsOpen(): Promise<boolean> {
  const [settings] = await rows<{ signups_open: boolean }>(db().from('settings').select('signups_open'))
  return settings?.signups_open ?? true
}

// ─── Profile ─────────────────────────────────────────────────────────────────

export interface Names {
  first_name: string
  last_name: string
}

/** null when the account has no tips profile yet. */
export async function fetchOwnNames(userId: string): Promise<Names | null> {
  const [profile] = await rows<Names>(db().from('profiles').select('first_name, last_name').eq('user_id', userId))
  return profile ?? null
}

export const createProfile = (userId: string, names: Names) =>
  changed(db().from('profiles').insert({ user_id: userId, ...names }).select())

export const renameProfile = (userId: string, names: Names) =>
  changed(db().from('profiles').update(names).eq('user_id', userId).select())