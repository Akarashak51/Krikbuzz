export interface User {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  strikeRate: number;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface InningsScorecard {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  currentOver: number;
  runRate: number;
  extras: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  recentBalls: string[];
}

export interface MatchInfo {
  id: string;
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  status: 'live' | 'completed';
  gameCycle: number;
  currentInnings: 1 | 2;
  lastSeq: number;
  inningsSummary: string[];
  scorecard: InningsScorecard;
}

export interface BallEvent {
  seq: number;
  matchId: string;
  gameCycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: string;
  totalRuns: number;
  isWicket: boolean;
  wicketType?: string;
  batter: string;
  bowler: string;
  commentary?: string;
  createdAt?: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictionsCount: number;
  exactHits: number;
}

export interface ChatMsg {
  id?: string;
  _id?: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface PredictionItem {
  _id: string;
  innings: 1 | 2;
  over: number;
  bucket: '0-5' | '6-10' | '11+';
  points: number;
  scored: boolean;
  actualRuns?: number;
}
