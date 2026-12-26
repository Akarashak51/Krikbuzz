import { ExtraType, RunsBucket } from '../models';

export interface BallLike {
  seq: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  wicketType?: string;
  batter: string;
  bowler: string;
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
  overRuns: Record<number, number>;
}

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function getRunsBucket(runs: number): RunsBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(predicted: RunsBucket, actualRuns: number): number {
  const actual = getRunsBucket(actualRuns);
  if (predicted === actual) return 10;
  const order: RunsBucket[] = ['0-5', '6-10', '11+'];
  const diff = Math.abs(order.indexOf(predicted) - order.indexOf(actual));
  return diff === 1 ? 3 : 0;
}

export function computeInningsScorecard(balls: BallLike[], innings: 1 | 2): InningsScorecard {
  const inningsBalls = balls.filter((b) => b.innings === innings);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overRuns: Record<number, number> = {};

  for (const b of inningsBalls) {
    runs += b.totalRuns;
    extras += b.extras;
    overRuns[b.over] = (overRuns[b.over] || 0) + b.totalRuns;
    if (b.isLegal) legalBalls += 1;
    if (b.isWicket) wickets += 1;

    const bat = batterMap.get(b.batter) ?? {
      name: b.batter,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
      strikeRate: 0,
    };
    bat.runs += b.runsOffBat;
    if (b.extraType !== 'wide') bat.balls += 1;
    if (b.runsOffBat === 4) bat.fours += 1;
    if (b.runsOffBat === 6) bat.sixes += 1;
    if (b.isWicket) bat.out = true;
    bat.strikeRate = bat.balls > 0 ? Number(((bat.runs / bat.balls) * 100).toFixed(1)) : 0;
    batterMap.set(b.batter, bat);

    const bowl = bowlerMap.get(b.bowler) ?? {
      name: b.bowler,
      legalBalls: 0,
      overs: '0.0',
      runsConceded: 0,
      wickets: 0,
      economy: 0,
    };
    if (b.isLegal) bowl.legalBalls += 1;
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') {
      bowl.runsConceded += b.totalRuns;
    }
    if (b.isWicket && b.wicketType !== 'run out') {
      bowl.wickets += 1;
    }
    bowl.overs = formatOvers(bowl.legalBalls);
    bowl.economy =
      bowl.legalBalls > 0 ? Number((bowl.runsConceded / (bowl.legalBalls / 6)).toFixed(2)) : 0;
    bowlerMap.set(b.bowler, bowl);
  }

  const oversDecimal = legalBalls / 6;
  const runRate = oversDecimal > 0 ? Number((runs / oversDecimal).toFixed(2)) : 0;

  const recentBalls = inningsBalls.slice(-12).map((b) => {
    if (b.isWicket) return 'W';
    if (b.extraType === 'wide') return `${b.totalRuns}WD`;
    if (b.extraType === 'noball') return `${b.totalRuns}NB`;
    return String(b.totalRuns);
  });

  return {
    innings,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    currentOver: Math.floor(legalBalls / 6),
    runRate,
    extras,
    batters: Array.from(batterMap.values()).sort((a, b) => b.runs - a.runs),
    bowlers: Array.from(bowlerMap.values()).sort((a, b) => b.wickets - a.wickets || a.economy - b.economy),
    recentBalls,
    overRuns,
  };
}
