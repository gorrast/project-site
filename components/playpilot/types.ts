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
