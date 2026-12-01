'use client'

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { LANG_COOKIE } from './lang'
import type { Lang, Text } from './types'

const dict = {
  // shell
  signIn: { sv: 'Logga in', en: 'Sign in' },
  account: { sv: 'Konto', en: 'Account' },
  language: { sv: 'Språk', en: 'Language' },
  loading: { sv: 'Laddar…', en: 'Loading…' },
  loadError: { sv: 'Det gick inte att hämta sidan. Kontrollera uppkopplingen och försök igen.', en: "The page couldn't be loaded. Check your connection and try again." },
  retry: { sv: 'Försök igen', en: 'Try again' },
  cancel: { sv: 'Avbryt', en: 'Cancel' },

  // /tips
  homeLead: { sv: 'Tippa matcher, slutspelslag och extrafrågor inför mästerskapen. Svårast rätt ger mest poäng.', en: 'Predict matches, knockout teams and bonus questions before each tournament. The fewer who get it right, the more it is worth.' },
  tournaments: { sv: 'Mästerskap', en: 'Tournaments' },
  noTournaments: { sv: 'Inga mästerskap är öppna just nu.', en: 'No tournaments are open right now.' },
  career: { sv: 'Genom tiderna', en: 'All time' },
  careerCaption: { sv: 'Avslutade mästerskap. Rankade efter guld, sedan silver och brons.', en: 'Finished tournaments. Ranked by gold, then silver and bronze.' },
  careerEmpty: { sv: 'Tabellen fylls på när det första mästerskapet är avslutat.', en: 'The table fills up once the first tournament is finished.' },
  player: { sv: 'Spelare', en: 'Player' },
  appearances: { sv: 'Delt.', en: 'Apps' },
  medals: { sv: 'Medaljer', en: 'Medals' },
  bestFinish: { sv: 'Bäst', en: 'Best' },
  openUntil: { sv: 'Öppet till {date}', en: 'Open until {date}' },
  locked: { sv: 'Tipsen är låsta', en: 'Predictions are locked' },
  archived: { sv: 'Avslutat', en: 'Finished' },

  // auth
  email: { sv: 'E-post', en: 'Email' },
  password: { sv: 'Lösenord', en: 'Password' },
  newPassword: { sv: 'Nytt lösenord', en: 'New password' },
  displayName: { sv: 'Visningsnamn', en: 'Display name' },
  displayNameHint: { sv: 'Syns i topplistan, även för den som inte är inloggad.', en: 'Shown on the leaderboard, also to visitors who are not signed in.' },
  passwordHint: { sv: 'Minst 8 tecken.', en: 'At least 8 characters.' },
  signUp: { sv: 'Skapa konto', en: 'Create account' },
  signOut: { sv: 'Logga ut', en: 'Sign out' },
  forgot: { sv: 'Glömt lösenordet?', en: 'Forgot your password?' },
  sendReset: { sv: 'Skicka länk', en: 'Send link' },
  toSignIn: { sv: 'Har du redan ett konto? Logga in', en: 'Already have an account? Sign in' },
  toSignUp: { sv: 'Ny här? Skapa konto', en: 'New here? Create an account' },
  working: { sv: 'Vänta…', en: 'Working…' },
  checkMail: { sv: 'Vi har skickat en länk till {email}. Öppna den för att bekräfta kontot. Titta i skräpposten om den inte kommer.', en: 'We sent a link to {email}. Open it to confirm the account. Check your spam folder if it does not arrive.' },
  checkMailReset: { sv: 'Om det finns ett konto för {email} har vi skickat en länk dit. Titta i skräpposten om den inte kommer.', en: 'If there is an account for {email}, we sent a link to it. Check your spam folder if it does not arrive.' },
  errCredentials: { sv: 'Fel e-post eller lösenord.', en: 'Wrong email or password.' },
  errUnconfirmed: { sv: 'Kontot är inte bekräftat. Öppna länken i mejlet vi skickade.', en: 'The account is not confirmed. Open the link in the email we sent.' },
  errNameTaken: { sv: 'Namnet är upptaget. Välj ett annat.', en: 'That name is taken. Choose another one.' },
  errNameLength: { sv: 'Namnet ska vara 2–40 tecken.', en: 'The name must be 2–40 characters.' },
  errPassword: { sv: 'Lösenordet är för kort eller för enkelt.', en: 'The password is too short or too simple.' },
  errSamePassword: { sv: 'Det är samma lösenord som förut.', en: 'That is the password you already have.' },
  errRate: { sv: 'För många försök. Vänta en stund och försök igen.', en: 'Too many attempts. Wait a while and try again.' },
  errGeneric: { sv: 'Något gick fel. Försök igen.', en: 'Something went wrong. Try again.' },
  confirmTitle: { sv: 'Bekräfta kontot', en: 'Confirm your account' },
  confirmLead: { sv: 'Tryck på knappen för att bekräfta din e-post och logga in.', en: 'Press the button to confirm your email and sign in.' },
  recoverTitle: { sv: 'Återställ lösenordet', en: 'Reset your password' },
  recoverLead: { sv: 'Tryck på knappen för att logga in och välja ett nytt lösenord.', en: 'Press the button to sign in and choose a new password.' },
  continue: { sv: 'Fortsätt', en: 'Continue' },
  errLink: { sv: 'Länken är ogiltig eller har gått ut. Begär en ny, eller logga in om kontot redan är bekräftat.', en: 'The link is invalid or has expired. Request a new one, or sign in if the account is already confirmed.' },
  save: { sv: 'Spara', en: 'Save' },
  saved: { sv: 'Sparat', en: 'Saved' },
  notSignedIn: { sv: 'Du är inte inloggad.', en: 'You are not signed in.' },

  // joining
  needAccount: { sv: 'Du behöver ett konto för att se den här sidan.', en: 'You need an account to see this page.' },
  joinTitle: { sv: 'Gå med', en: 'Join' },
  joinLead: { sv: 'Skriv koden du har fått för att vara med i {name}.', en: 'Enter the code you were given to take part in {name}.' },
  joinCode: { sv: 'Kod', en: 'Code' },
  join: { sv: 'Gå med', en: 'Join' },
  errCode: { sv: 'Fel kod, eller så har mästerskapet stängt.', en: 'Wrong code, or the tournament has closed.' },
  closedNotJoined: { sv: 'Anmälan är stängd.', en: 'Joining is closed.' },
  leave: { sv: 'Lämna mästerskapet', en: 'Leave the tournament' },
  leaveWarning: { sv: 'Alla dina tips raderas. Det går inte att ångra.', en: 'All your predictions are deleted. This cannot be undone.' },
  leaveConfirm: { sv: 'Radera mina tips och lämna', en: 'Delete my predictions and leave' },

  // tournament shell
  tabPredictions: { sv: 'Tips', en: 'Predictions' },
  tabStatus: { sv: 'Läget', en: 'Status' },
  tabLeaderboard: { sv: 'Topplista', en: 'Leaderboard' },
  tabSocial: { sv: 'Snack', en: 'Social' },
  notFound: { sv: 'Mästerskapet finns inte.', en: 'There is no such tournament.' },
  archivedBanner: { sv: 'Mästerskapet är avslutat. Allt går att läsa men inget går att ändra.', en: 'This tournament is finished. Everything can be read and nothing can be changed.' },
  downloadExcel: { sv: 'Ladda ner Excel', en: 'Download Excel' },
  closesAt: { sv: 'Tipsen låses {date}', en: 'Predictions lock {date}' },

  // predictions
  groupMatches: { sv: 'Gruppspel', en: 'Group matches' },
  groupMatchesCaption: { sv: '1 = hemmaseger, X = oavgjort, 2 = bortaseger. FIFA-ranking inom parentes.', en: '1 = home win, X = draw, 2 = away win. FIFA ranking in brackets.' },
  group: { sv: 'Grupp {letter}', en: 'Group {letter}' },
  stagePicks: { sv: 'Slutspel', en: 'Knockout stages' },
  stagePicksCaption: { sv: 'Lagen som når varje omgång. Kvartsfinal och framåt ger dubbla poäng.', en: 'The teams that reach each round. The quarter-finals and later score double.' },
  bonusPicks: { sv: 'Extrafrågor', en: 'Bonus questions' },
  bonusCaption: { sv: 'Samma poäng oavsett vad de andra svarar. Nära rätt ger delpoäng på frågor med ett tal.', en: 'Worth the same whatever the others answer. Close answers to number questions score partially.' },
  progress: { sv: '{done}/{total} ifyllt', en: '{done}/{total} done' },
  saving: { sv: 'Sparar…', en: 'Saving…' },
  allSaved: { sv: 'Allt är sparat', en: 'Everything is saved' },
  saveError: { sv: 'Det gick inte att spara. Dina senast sparade tips visas.', en: "Couldn't save. Your last saved predictions are shown." },
  choose: { sv: 'Välj…', en: 'Choose…' },
  showPlayer: { sv: 'Visa tips från', en: 'Show predictions from' },
  correctAnswer: { sv: 'Rätt svar: {answer}', en: 'Correct answer: {answer}' },
  notScored: { sv: 'Frågan räknas inte.', en: 'This question does not count.' },
  pointsSuffix: { sv: 'p', en: 'p' },
  medalBonus: { sv: 'Medaljbonus', en: 'Medal bonus' },
  noPicks: { sv: 'Ingen har tippat i det här mästerskapet.', en: 'Nobody has made predictions in this tournament.' },
  warnNotIn: { sv: '{team} är med i {stage} men inte i {previous}.', en: '{team} is in {stage} but not in {previous}.' },
  warnBronze: { sv: '{team} kan inte både spela final och vinna bronsmatchen.', en: '{team} cannot both play the final and win the third-place match.' },
  warnTitle: { sv: 'Dina val hänger inte ihop. Det är tillåtet, men kontrollera att det är meningen.', en: 'Your picks do not add up. That is allowed, but check that it is what you want.' },

  // stages
  r32: { sv: 'sextondelsfinal', en: 'the round of 32' },
  r16: { sv: 'åttondelsfinal', en: 'the round of 16' },
  qf: { sv: 'kvartsfinal', en: 'the quarter-finals' },
  sf: { sv: 'semifinal', en: 'the semi-finals' },
  final: { sv: 'final', en: 'the final' },
  bronze: { sv: 'bronsmatch', en: 'the third-place match' },
  champion: { sv: 'guld', en: 'the title' },
  title_r32: { sv: 'Sextondelsfinal', en: 'Round of 32' },
  title_r16: { sv: 'Åttondelsfinal', en: 'Round of 16' },
  title_qf: { sv: 'Kvartsfinal', en: 'Quarter-finals' },
  title_sf: { sv: 'Semifinal', en: 'Semi-finals' },
  title_final: { sv: 'Final', en: 'Final' },
  title_bronze: { sv: 'Vinnare av bronsmatchen', en: 'Third-place winner' },
  title_champion: { sv: 'Världsmästare', en: 'Champion' },
  title_bronze_match: { sv: 'Bronsmatch', en: 'Third-place match' },

  // status
  groups: { sv: 'Grupper', en: 'Groups' },
  bracket: { sv: 'Slutspel', en: 'Bracket' },
  statusView: { sv: 'Vy', en: 'View' },
  team: { sv: 'Lag', en: 'Team' },
  played: { sv: 'S', en: 'P' },
  wonDrawnLost: { sv: 'V-O-F', en: 'W-D-L' },
  goals: { sv: 'Mål', en: 'Goals' },
  pts: { sv: 'P', en: 'Pts' },
  standingsNote: { sv: 'Vid lika poäng: målskillnad, sedan gjorda mål. FIFA:s övriga särskiljning räknas inte in.', en: 'Ties: goal difference, then goals scored. FIFA’s further tie-breaks are not applied.' },
  winnerOfGroup: { sv: 'Etta {group}', en: 'Winner {group}' },
  runnerUpOfGroup: { sv: 'Tvåa {group}', en: 'Runner-up {group}' },
  winnerOfMatch: { sv: 'Vinnare {no}', en: 'Winner {no}' },
  loserOfMatch: { sv: 'Förlorare {no}', en: 'Loser {no}' },
  toBeDecided: { sv: 'Ej klart', en: 'To be decided' },
  afterPens: { sv: 'str.', en: 'pens' },

  // leaderboard
  leaderboard: { sv: 'Topplista', en: 'Leaderboard' },
  leaderboardOpen: { sv: 'Deltagarna hittills. Tipsen blir synliga för alla när de låses.', en: 'Everyone who has joined so far. Predictions become visible to all when they lock.' },
  leaderboardLive: { sv: '{played} av {total} matcher spelade. Klicka på en spelare för att se tipsen.', en: '{played} of {total} matches played. Click a player to see their predictions.' },
  nobodyYet: { sv: 'Ingen har gått med än.', en: 'Nobody has joined yet.' },
  matchesCol: { sv: 'Matcher', en: 'Matches' },
  stagesCol: { sv: 'Slutspel', en: 'Stages' },
  bonusCol: { sv: 'Extra', en: 'Bonus' },
  medalCol: { sv: 'Medalj', en: 'Medal' },
  total: { sv: 'Totalt', en: 'Total' },

  // analysis
  winChance: { sv: 'Vinst', en: 'Win' },
  chances: { sv: 'Vinstchans över tid', en: 'Win chance over time' },
  chancesCaption: { sv: 'Andel av de simulerade fortsättningarna där spelaren vinner. Senast beräknat {date}, efter {played} matcher.', en: 'Share of simulated outcomes in which the player wins. Last calculated {date}, after {played} matches.' },
  chancesPlayer: { sv: 'Framhävd spelare', en: 'Highlighted player' },
  expected: { sv: '{name}: {win} vinst, {top3} topp tre, {points} p väntade', en: '{name}: {win} to win, {top3} for the top three, {points} p expected' },

  // social
  writePost: { sv: 'Skriv något', en: 'Write something' },
  post: { sv: 'Publicera', en: 'Post' },
  reply: { sv: 'Svara', en: 'Reply' },
  delete: { sv: 'Radera', en: 'Delete' },
  like: { sv: 'Gilla', en: 'Like' },
  unlike: { sv: 'Sluta gilla', en: 'Unlike' },
  noPosts: { sv: 'Ingen har skrivit något än.', en: 'Nobody has written anything yet.' },
  postError: { sv: 'Det gick inte att spara. Försök igen.', en: "Couldn't save. Try again." },
  readOnlyFeed: { sv: 'Bara deltagare kan skriva, så länge mästerskapet pågår.', en: 'Only participants can post, and only while the tournament is running.' },
} satisfies Record<string, Text>

export type TextKey = keyof typeof dict

interface LangValue {
  lang: Lang
  setLang: (lang: Lang) => void
}

const LangContext = createContext<LangValue>({ lang: 'sv', setLang: () => {} })

/** `initial` comes from the cookie on the server, so the first paint is already in the right language. */
export function LangProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, set] = useState(initial)
  const setLang = useCallback((next: Lang) => {
    document.cookie = `${LANG_COOKIE}=${next}; path=/tips; max-age=31536000; samesite=lax`
    set(next)
  }, [])
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang])
  return (
    <LangContext.Provider value={value}>
      <div lang={lang}>{children}</div>
    </LangContext.Provider>
  )
}

const LOCALE: Record<Lang, string> = { sv: 'sv-SE', en: 'en-GB' }

export function useT() {
  const { lang, setLang } = useContext(LangContext)
  return useMemo(() => {
    const date = new Intl.DateTimeFormat(LOCALE[lang], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    const day = new Intl.DateTimeFormat(LOCALE[lang], { day: 'numeric', month: 'short' })
    const longDate = new Intl.DateTimeFormat(LOCALE[lang], { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    const points = new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: 2 })
    const percent = new Intl.NumberFormat(LOCALE[lang], { style: 'percent', maximumFractionDigits: 1 })
    return {
      lang,
      setLang,
      t: (key: TextKey, vars: Record<string, string | number> = {}) =>
        dict[key][lang].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? '')),
      /** A bilingual text that lives in code (bonus questions). */
      pick: (text: Text) => text[lang],
      teamName: (team: { name_sv: string; name_en: string }) => (lang === 'sv' ? team.name_sv : team.name_en),
      date: (iso: string) => date.format(new Date(iso)),
      day: (time: number) => day.format(time),
      longDate: (iso: string) => longDate.format(new Date(iso)),
      points: (n: number) => points.format(n),
      percent: (share: number) => percent.format(share),
    }
  }, [lang, setLang])
}
