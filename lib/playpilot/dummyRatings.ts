import type { PlayPilotRating } from '@/components/playpilot/types'

// Made-up ratings for local development, where Cloudflare blocks the real lookups.
// Any username works and always gives the same ratings. These names act out special cases:
//   fail: the lookup fails    retry: fails twice, then works
//   empty: no ratings         tiny: five ratings
const CATALOGUE = `
The Godfather|movie|1972|Crime,Drama|SkyShowtime
Pulp Fiction|movie|1994|Crime,Drama|Viaplay
The Dark Knight|movie|2008|Action,Crime,Drama|HBO Max
Heat|movie|1995|Crime,Action,Thriller|Disney+
Goodfellas|movie|1990|Crime,Biography,Drama|HBO Max
Fargo|movie|1996|Crime,Thriller|Viaplay
Se7en|movie|1995|Crime,Mystery,Thriller|Netflix
Zodiac|movie|2007|Crime,Mystery,Drama|SkyShowtime
Parasite|movie|2019|Drama,Thriller|Viaplay,SVT Play
Prisoners|movie|2013|Crime,Mystery,Thriller|Netflix
Alien|movie|1979|Horror,Sci-Fi|Disney+
Aliens|movie|1986|Action,Sci-Fi|Disney+
The Thing|movie|1982|Horror,Sci-Fi|
The Shining|movie|1980|Horror|HBO Max
Hereditary|movie|2018|Horror,Mystery|Netflix
Midsommar|movie|2019|Horror,Drama|SVT Play
Get Out|movie|2017|Horror,Mystery,Thriller|Netflix
The Witch|movie|2015|Horror,Mystery|
Scream|movie|1996|Horror,Mystery|SkyShowtime
Halloween|movie|1978|Horror,Thriller|
Blade Runner|movie|1982|Sci-Fi,Thriller|HBO Max
Dune|movie|2021|Sci-Fi,Adventure|HBO Max
Arrival|movie|2016|Sci-Fi,Drama|Netflix
Interstellar|movie|2014|Sci-Fi,Adventure,Drama|SkyShowtime
The Matrix|movie|1999|Sci-Fi,Action|HBO Max
Ex Machina|movie|2014|Sci-Fi,Drama|Viaplay
Star Wars|movie|1977|Sci-Fi,Adventure|Disney+
Jupiter Ascending|movie|2015|Sci-Fi,Action|
The Martian|movie|2015|Sci-Fi,Adventure|Disney+
Gravity|movie|2013|Sci-Fi,Thriller|HBO Max
Mad Max: Fury Road|movie|2015|Action,Adventure|HBO Max
Die Hard|movie|1988|Action,Thriller|Disney+
John Wick|movie|2014|Action,Thriller|Viaplay
Gladiator|movie|2000|Action,Drama,History|SkyShowtime
Top Gun|movie|1986|Action,Drama|SkyShowtime
Speed|movie|1994|Action,Thriller|Disney+
Batman & Robin|movie|1997|Action|HBO Max
Transformers|movie|2007|Action,Sci-Fi|SkyShowtime
Skyfall|movie|2012|Action,Thriller|Viaplay
Casino Royale|movie|2006|Action,Thriller|Viaplay
The Big Lebowski|movie|1998|Comedy,Crime|SkyShowtime
Superbad|movie|2007|Comedy|Netflix
Hot Fuzz|movie|2007|Comedy,Action|Netflix
Airplane!|movie|1980|Comedy|SkyShowtime
Groundhog Day|movie|1993|Comedy,Romance,Fantasy|Netflix
Mean Girls|movie|2004|Comedy|SkyShowtime
The Grand Budapest Hotel|movie|2014|Comedy,Drama|Disney+
Grown Ups|movie|2010|Comedy|Netflix
Force Majeure|movie|2014|Comedy,Drama|SVT Play
Triangle of Sadness|movie|2022|Comedy,Drama|SVT Play
Titanic|movie|1997|Romance,Drama|Disney+
La La Land|movie|2016|Romance,Music,Drama|Viaplay
Before Sunrise|movie|1995|Romance,Drama|
Notting Hill|movie|1999|Romance,Comedy|Netflix
Pride & Prejudice|movie|2005|Romance,Drama|Netflix
The Notebook|movie|2004|Romance,Drama|Viaplay
Whiplash|movie|2014|Music,Drama|Netflix
Amadeus|movie|1984|Music,Biography,Drama|
Spirited Away|movie|2001|Animation,Fantasy,Family|Netflix
Toy Story|movie|1995|Animation,Family,Comedy|Disney+
WALL-E|movie|2008|Animation,Family,Sci-Fi|Disney+
Shrek|movie|2001|Animation,Family,Comedy|SkyShowtime
Up|movie|2009|Animation,Family,Adventure|Disney+
The Lion King|movie|1994|Animation,Family|Disney+
Frozen|movie|2013|Animation,Family|Disney+
Harry Potter|movie|2001|Fantasy,Family,Adventure|HBO Max
The Two Towers|movie|2002|Fantasy,Adventure|HBO Max
Pan's Labyrinth|movie|2006|Fantasy,Drama|
Schindler's List|movie|1993|History,War,Drama|SkyShowtime
Saving Private Ryan|movie|1998|War,Drama|SkyShowtime
1917|movie|2019|War,Drama|Viaplay
Apocalypse Now|movie|1979|War,Drama|Viaplay
Oppenheimer|movie|2023|History,Biography,Drama|SkyShowtime
Unforgiven|movie|1992|Western,Drama|HBO Max
Django Unchained|movie|2012|Western,Drama|Netflix
Free Solo|movie|2018|Documentary,Sport|Disney+
Senna|movie|2010|Documentary,Sport|Netflix
Cats|movie|2019|Musical,Family|
Breaking Bad|series|2008|Crime,Drama|Netflix
The Wire|series|2002|Crime,Drama|HBO Max
The Sopranos|series|1999|Crime,Drama|HBO Max
Chernobyl|series|2019|History,Drama|HBO Max
Severance|series|2022|Sci-Fi,Mystery|Apple TV
Stranger Things|series|2016|Sci-Fi,Horror|Netflix
The Office|series|2005|Comedy|SkyShowtime
Fleabag|series|2016|Comedy,Drama|Amazon Prime
Game of Thrones|series|2011|Fantasy,Drama|HBO Max
The Bear|series|2022|Drama,Comedy|Disney+
Succession|series|2018|Drama,Comedy|HBO Max
Planet Earth|series|2006|Documentary|SVT Play
`.trim().split('\n').map((line, i) => {
  const [title, type, year, genres, services] = line.split('|')
  return { id: `dummy${i}`, title, type: type as 'movie' | 'series', year: Number(year), genres: genres.split(','), streaming: services ? services.split(',') : [] }
})

/** A number from 0 to 1 that is always the same for the same text. */
function chance(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  // Mixes the bits once more; without it, texts that end alike land close together.
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507)
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909)
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32
}

/** Roughly bell-shaped around 0, from -1 to 1. */
const wobble = (text: string) => (chance(`${text}1`) + chance(`${text}2`) + chance(`${text}3`)) / 1.5 - 1

export function dummyRatings(username: string): PlayPilotRating[] {
  if (username === 'empty') return []
  const kindness = wobble(`${username} kindness`) * 2
  const range = 0.7 + chance(`${username} range`) * 0.8
  const activity = 0.5 + chance(`${username} activity`) * 0.4

  const ratings = CATALOGUE.filter(t => chance(`${username} seen ${t.id}`) < activity).map(t => {
    const quality = wobble(`quality ${t.id}`) * 2.5
    const taste = t.genres.reduce((sum, g) => sum + wobble(`${username} likes ${g}`) * 2, 0) / t.genres.length
    const score = 7 + kindness + range * (quality + taste + wobble(`${username} on ${t.id}`) * 2)
    return { ...t, score: Math.min(10, Math.max(1, Math.round(score))) }
  })
  return username === 'tiny' ? ratings.slice(0, 5) : ratings
}

/** Waits about as long as a real lookup, so the loading state can be seen. */
export async function dummyLookup(username: string, onRetry: (info: { attempt: number; maxAttempts: number; status: number; waitMs: number }) => void) {
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
  await wait(700 + chance(`${username} delay`) * 2300)
  if (username === 'retry' || username === 'fail') {
    for (const attempt of [1, 2]) {
      onRetry({ attempt, maxAttempts: 4, status: 403, waitMs: 2000 })
      await wait(2000)
    }
  }
  if (username === 'fail') throw new Error('PlayPilot blocked the lookup (HTTP 403). It usually works again in a minute')
  const ratings = dummyRatings(username)
  return { uuid: `dummy-${username}`, ratings, totalRatings: ratings.length }
}
