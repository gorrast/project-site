export interface PlayPilotRating {
  /** PlayPilot's `sid`: the same title has the same id on every profile. */
  id: string;
  title: string;
  score: number;
  type: 'movie' | 'series' | null;
  year: number | null;
  genres: string[];
  /** Services that stream it in Sweden without paying per title. */
  streaming: string[];
}

/** Someone being compared. `index` is their place in the form and decides their mark. */
export interface Person {
  index: number;
  /** Shown by number instead of shape, when there are more people than shapes. */
  numbered: boolean;
  name: string;
  ratings: PlayPilotRating[];
}

export interface PlayPilotRatingsResponse {
  username: string;
  uuid: string;
  ratings: PlayPilotRating[];
  totalRatings: number | null;
  /** Made-up ratings, only in local development. */
  dummy?: boolean;
}

/** A title without anyone's score, as the recommendations for everyone send it. */
export type TitleInfo = Omit<PlayPilotRating, 'score'>;

/** What /api/playpilot/everyone needs about each person compared. */
export interface EveryoneMember {
  uuid: string;
  ratings: Pick<PlayPilotRating, 'id' | 'score' | 'genres'>[];
}

export interface EveryoneResponse {
  /** Sampled users the predictions came from. */
  poolSize: number;
  /** Places of the people who share too few titles with every sampled user to be predicted. */
  missing: number[];
  /** Best `least` first. `expected` follows the order of the people. */
  picks: { title: TitleInfo; expected: number[]; least: number; average: number }[];
}
