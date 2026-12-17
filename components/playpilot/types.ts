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

export interface PlayPilotRatingsResponse {
  username: string;
  uuid: string;
  ratings: PlayPilotRating[];
  totalRatings: number | null;
}
