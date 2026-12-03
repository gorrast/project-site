// English only for now. Swedish, if it comes, goes through an i18n library keyed by these names.
const dict = {
  // shell
  signIn: 'Sign in',
  account: 'Account',
  loading: 'Loading…',
  loadError: "The page couldn't be loaded. Check your connection and try again.",
  retry: 'Try again',
  cancel: 'Cancel',

  // /tips
  homeLead: 'Predict matches, knockout teams and bonus questions before each tournament. The fewer who get it right, the more it is worth.',
  tournaments: 'Now and upcoming',
  noTournaments: 'No tournaments are open right now.',
  history: 'History',
  historyEmpty: 'Finished tournaments show up here.',
  yourFinish: 'You finished {rank} of {count}, {points} p',
  notPlayed: 'You did not take part',
  home: 'Home',
  career: 'All-time stats',
  careerCaption: 'Finished tournaments. Ranked by gold, then silver and bronze.',
  careerEmpty: 'The table fills up once the first tournament is finished.',
  player: 'Player',
  appearances: 'Apps',
  medals: 'Medals',
  bestFinish: 'Best',
  openUntil: 'Open until {date}',
  locked: 'Predictions are locked',
  archived: 'Finished',

  // auth
  email: 'Email',
  password: 'Password',
  newPassword: 'New password',
  setupTitle: 'Finish setting up',
  setupLead: 'Your account has no tips profile yet. Enter your name to continue.',
  firstName: 'First name',
  lastName: 'Surname',
  namesHint: 'Shown to other signed-in players on leaderboards and in the feed.',
  passwordHint: 'At least 8 characters.',
  signUp: 'Create account',
  signOut: 'Sign out',
  forgot: 'Forgot your password?',
  sendReset: 'Send link',
  toSignIn: 'Already have an account? Sign in',
  toSignUp: 'New here? Create an account',
  working: 'Working…',
  checkMail: 'We sent a link to {email}. Open it to confirm the account. Check your spam folder if it does not arrive.',
  checkMailReset: 'If there is an account for {email}, we sent a link to it. Check your spam folder if it does not arrive.',
  errCredentials: 'Wrong email or password.',
  errUnconfirmed: 'The account is not confirmed. Open the link in the email we sent.',
  errNames: 'Enter both a first name and a surname, up to 40 characters each.',
  errPassword: 'The password is too short or too simple.',
  errSamePassword: 'That is the password you already have.',
  errRate: 'Too many attempts. Wait a while and try again.',
  errGeneric: 'Something went wrong. Try again.',
  confirmTitle: 'Confirm your account',
  confirmLead: 'Press the button to confirm your email and sign in.',
  recoverTitle: 'Reset your password',
  recoverLead: 'Press the button to sign in and choose a new password.',
  continue: 'Continue',
  errLink: 'The link is invalid or has expired. Request a new one, or sign in if the account is already confirmed.',
  save: 'Save',
  saved: 'Saved',
  notSignedIn: 'You are not signed in.',

  // joining
  needAccount: 'You need an account to see this page.',
  joinTitle: 'Join',
  joinLead: 'Enter the code you were given to take part in {name}.',
  joinCode: 'Code',
  join: 'Join',
  errCode: 'Wrong code, or the tournament has closed.',
  closedNotJoined: 'Joining is closed.',
  leave: 'Leave the tournament',
  leaveWarning: 'All your predictions are deleted. This cannot be undone.',
  leaveConfirm: 'Delete my predictions and leave',

  // tournament shell
  tabPredictions: 'Predictions',
  tabStatus: 'Status',
  tabLeaderboard: 'Leaderboard',
  tabSocial: 'Social',
  notFound: 'There is no such tournament.',
  archivedBanner: 'This tournament is finished. Everything can be read and nothing can be changed.',
  downloadExcel: 'Download Excel',
  closesAt: 'Predictions lock {date}',

  // predictions
  groupMatches: 'Group matches',
  groupMatchesCaption: '1 = home win, X = draw, 2 = away win. FIFA ranking in brackets.',
  group: 'Group {letter}',
  stagePicks: 'Knockout stages',
  stagePicksCaption: 'The teams that reach each round. The quarter-finals and later score double.',
  bonusPicks: 'Bonus questions',
  bonusCaption: 'Worth the same whatever the others answer. Close answers to number questions score partially.',
  progress: '{done}/{total} done',
  saving: 'Saving…',
  allSaved: 'Everything is saved',
  saveError: "Couldn't save. Your last saved predictions are shown.",
  choose: 'Choose…',
  showPlayer: 'Show predictions from',
  correctAnswer: 'Correct answer: {answer}',
  notScored: 'This question does not count.',
  pointsSuffix: 'p',
  medalBonus: 'Medal bonus',
  noPicks: 'Nobody has made predictions in this tournament.',
  warnNotIn: '{team} is in {stage} but not in {previous}.',
  warnBronze: '{team} cannot both play the final and win the third-place match.',
  warnTitle: 'Your picks do not add up. That is allowed, but check that it is what you want.',

  // stages
  r32: 'the round of 32',
  r16: 'the round of 16',
  qf: 'the quarter-finals',
  sf: 'the semi-finals',
  final: 'the final',
  bronze: 'the third-place match',
  champion: 'the title',
  title_r32: 'Round of 32',
  title_r16: 'Round of 16',
  title_qf: 'Quarter-finals',
  title_sf: 'Semi-finals',
  title_final: 'Final',
  title_bronze: 'Third-place winner',
  title_champion: 'Champion',
  title_bronze_match: 'Third-place match',

  // status
  groups: 'Groups',
  bracket: 'Bracket',
  statusView: 'View',
  team: 'Team',
  played: 'P',
  wonDrawnLost: 'W-D-L',
  goals: 'Goals',
  pts: 'Pts',
  standingsNote: 'Ties: goal difference, then goals scored. FIFA’s further tie-breaks are not applied.',
  winnerOfGroup: 'Winner {group}',
  runnerUpOfGroup: 'Runner-up {group}',
  winnerOfMatch: 'Winner {no}',
  loserOfMatch: 'Loser {no}',
  toBeDecided: 'To be decided',
  afterPens: 'pens',

  // leaderboard
  leaderboard: 'Leaderboard',
  leaderboardOpen: 'Everyone who has joined so far, in the order they joined, and whether their predictions are complete. The predictions themselves become visible when they lock.',
  predictionsCol: 'Predictions',
  picksDone: 'Done',
  picksNotDone: 'Not done',
  doneCount: '{done} of {total} done',
  leaderboardLive: '{played} of {total} matches played. Click a player to see their predictions.',
  nobodyYet: 'Nobody has joined yet.',
  matchesCol: 'Matches',
  stagesCol: 'Stages',
  bonusCol: 'Bonus',
  medalCol: 'Medal',
  total: 'Total',

  // analysis
  winChance: 'Win',
  chances: 'Win chance over time',
  chancesCaption: 'Share of simulated outcomes in which the player wins. Last calculated {date}, after {played} matches.',
  chancesPlayer: 'Highlighted player',
  expected: '{name}: {win} to win, {top3} for the top three, {points} p expected',

  // social
  writePost: 'Write something',
  post: 'Post',
  reply: 'Reply',
  delete: 'Delete',
  like: 'Like',
  unlike: 'Unlike',
  noPosts: 'Nobody has written anything yet.',
  postError: "Couldn't save. Try again.",
  readOnlyFeed: 'Only participants can post, and only while the tournament is running.',
} satisfies Record<string, string>

export type TextKey = keyof typeof dict

const LOCALE = 'en-GB'
const dateFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' })
const longDateFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const pointsFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 })
const percentFormat = new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 1 })

const text = {
  t: (key: TextKey, vars: Record<string, string | number> = {}) =>
    dict[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? '')),
  date: (iso: string) => dateFormat.format(new Date(iso)),
  day: (time: number) => dayFormat.format(time),
  longDate: (iso: string) => longDateFormat.format(new Date(iso)),
  points: (n: number) => pointsFormat.format(n),
  percent: (share: number) => percentFormat.format(share),
}

/** UI strings and formatters. A hook so callers stay put when a real i18n library replaces it. */
export function useT() {
  return text
}
