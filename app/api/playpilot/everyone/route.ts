import { createClient } from '@supabase/supabase-js';
import { MAX_PEOPLE, recommendForGroup } from '@/lib/playpilot/compare';
import type { PlayPilotRating, EveryoneMember, EveryoneResponse } from '@/components/playpilot/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

// `next dev` uses made-up users, like the ratings route, so this works without Supabase.
const USE_DUMMY_DATA = process.env.NODE_ENV === 'development' && process.env.PLAYPILOT_DATA !== 'live';
/** The pool changes only when scripts/playpilot_pool.py runs, so a warm function keeps it this long. */
const POOL_TTL_MS = 60 * 60 * 1000;
const MAX_RATINGS_PER_MEMBER = 20_000;

interface PoolRater {
  uuid: string;
  ratings: PlayPilotRating[];
}

let cache: { at: number; pool: Promise<PoolRater[]> } | null = null;

async function fetchPages<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, size: number) {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await query(from, from + size - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < size) return rows;
  }
}

async function loadPool(): Promise<PoolRater[]> {
  if (USE_DUMMY_DATA) {
    const { dummyRatings } = await import('@/lib/playpilot/dummyRatings');
    return Array.from({ length: 60 }, (_, i) => ({ uuid: `dummy-pool${i}`, ratings: dummyRatings(`pool${i}`) }));
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('The sampled users aren\'t set up on this deployment');
  const db = createClient(url, key, { auth: { persistSession: false }, db: { schema: 'playpilot' } });

  const titleRows = await fetchPages<Omit<PlayPilotRating, 'score' | 'id'> & { sid: string }>(
    (from, to) => db.from('titles').select('sid, title, type, year, genres, streaming').order('sid').range(from, to),
    1000
  );
  const titles = new Map(titleRows.map(({ sid, ...t }) => [sid, { id: sid, ...t }]));

  const raterRows = await fetchPages<{ uuid: string; ratings: [string, number][] }>(
    (from, to) => db.from('raters').select('uuid, ratings').order('uuid').range(from, to),
    100
  );
  return raterRows.map(({ uuid, ratings }) => ({
    uuid,
    ratings: ratings.flatMap(([sid, score]) => {
      const title = titles.get(sid);
      return title ? [{ ...title, score }] : [];
    }),
  }));
}

function pool(): Promise<PoolRater[]> {
  if (!cache || Date.now() - cache.at > POOL_TTL_MS) {
    const loading = loadPool();
    cache = { at: Date.now(), pool: loading };
    // A failed load isn't kept, so the next request tries again.
    loading.catch(() => { if (cache?.pool === loading) cache = null; });
  }
  return cache.pool;
}

/** Keeps only what the predictions use, so nothing else from the request reaches them. */
function parseMembers(body: unknown): EveryoneMember[] | null {
  const members = (body as { members?: unknown })?.members;
  if (!Array.isArray(members) || members.length < 2 || members.length > MAX_PEOPLE) return null;
  const parsed: EveryoneMember[] = [];
  for (const m of members) {
    if (!m || !Array.isArray(m.ratings) || m.ratings.length > MAX_RATINGS_PER_MEMBER) return null;
    const ratings = [];
    for (const r of m.ratings) {
      if (typeof r?.id !== 'string' || typeof r.score !== 'number' || !Array.isArray(r.genres)) return null;
      ratings.push({ id: r.id, score: r.score, genres: r.genres.filter((g: unknown) => typeof g === 'string') });
    }
    parsed.push({ uuid: typeof m.uuid === 'string' ? m.uuid : '', ratings });
  }
  return parsed;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function POST(request: Request) {
  const members = parseMembers(await request.json().catch(() => null));
  if (!members) return json({ error: 'Send two or more people with their ratings' }, 400);

  try {
    // Someone compared can also be one of the sampled users; they shouldn't predict themselves.
    const uuids = new Set(members.map(m => m.uuid));
    const others = (await pool()).filter(r => !uuids.has(r.uuid));
    const asRatings = (m: EveryoneMember) =>
      m.ratings.map(r => ({ ...r, title: '', type: null, year: null, streaming: [] }) satisfies PlayPilotRating);
    const { picks, missing } = recommendForGroup(members.map(asRatings), others.map(r => r.ratings));

    const response: EveryoneResponse = {
      poolSize: others.length,
      missing,
      // Drop the score of whichever sampled user the title object came from.
      picks: picks.map(({ title, expected, least }) => ({ title: { ...title, score: undefined }, expected, least })),
    };
    return json(response);
  } catch (error) {
    console.error('PlayPilot recommendations for everyone failed:', error);
    return json({ error: error instanceof Error ? error.message : 'Failed to recommend' }, 500);
  }
}
