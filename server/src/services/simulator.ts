import { Ball, Match, Prediction, ExtraType } from '../models';
import { computeInningsScorecard, scorePredictionBucket } from './scorecard';
import { generateBallCommentary, generateInningsSummary } from './ai';
import { wsHub } from '../ws/hub';

const TEAM_A_BATTERS = [
  'R. Sharma', 'S. Gill', 'V. Kohli', 'S. Yadav', 'H. Pandya',
  'R. Jadeja', 'R. Pant', 'A. Patel', 'J. Bumrah', 'M. Siraj', 'K. Yadav',
];
const TEAM_B_BATTERS = [
  'T. Head', 'M. Marsh', 'S. Smith', 'G. Maxwell', 'M. Stoinis',
  'J. Inglis', 'P. Cummins', 'M. Starc', 'A. Zampa', 'J. Hazlewood', 'N. Ellis',
];
const TEAM_A_BOWLERS = ['J. Bumrah', 'M. Siraj', 'H. Pandya', 'K. Yadav', 'R. Jadeja'];
const TEAM_B_BOWLERS = ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'G. Maxwell'];

export async function ensureDemoMatch() {
  await Match.findOneAndUpdate(
    { matchId: 'demo' },
    {
      $setOnInsert: {
        matchId: 'demo',
        title: 'IND vs AUS · Live T10 Demo',
        teamA: 'India',
        teamB: 'Australia',
        oversPerInnings: 10,
        status: 'live',
        gameCycle: 1,
        currentInnings: 1,
        lastSeq: 0,
        inningsSummary: [],
      },
    },
    { upsert: true, new: true }
  );
}

function rollOutcome(): {
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: string;
} {
  const r = Math.random();
  if (r < 0.06) return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false };
  if (r < 0.08) return { runsOffBat: 1, extras: 1, extraType: 'noball', isLegal: false, isWicket: false };
  if (r < 0.14) {
    const types = ['bowled', 'caught', 'lbw', 'run out'];
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: true,
      wicketType: types[Math.floor(Math.random() * types.length)],
    };
  }
  if (r < 0.40) return { runsOffBat: 0, extras: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.70) return { runsOffBat: 1, extras: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.81) return { runsOffBat: 2, extras: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.93) return { runsOffBat: 4, extras: 0, extraType: 'none', isLegal: true, isWicket: false };
  return { runsOffBat: 6, extras: 0, extraType: 'none', isLegal: true, isWicket: false };
}

export async function getLeaderboardData(matchId: string) {
  const rows = await Prediction.aggregate([
    { $match: { matchId } },
    {
      $group: {
        _id: '$userId',
        userName: { $last: '$userName' },
        points: { $sum: '$points' },
        predictionsCount: { $sum: 1 },
        exactHits: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
      },
    },
    { $sort: { points: -1, exactHits: -1, userName: 1 } },
    { $limit: 50 },
  ]);

  return rows.map((r, idx) => ({
    rank: idx + 1,
    userId: String(r._id),
    name: r.userName,
    points: r.points,
    predictionsCount: r.predictionsCount,
    exactHits: r.exactHits,
  }));
}

async function scoreOverPredictions(
  matchId: string,
  gameCycle: number,
  innings: 1 | 2,
  over: number,
  actualRuns: number
) {
  const preds = await Prediction.find({ matchId, gameCycle, innings, over, scored: false });
  if (preds.length === 0) return;

  await Promise.all(
    preds.map(async (p) => {
      p.points = scorePredictionBucket(p.bucket, actualRuns);
      p.actualRuns = actualRuns;
      p.scored = true;
      await p.save();
    })
  );

  const leaderboard = await getLeaderboardData(matchId);
  wsHub.broadcastEvent(matchId, {
    type: 'leaderboard',
    matchId,
    over,
    actualRuns,
    leaderboard,
  });
}

export async function simulateNextBall(matchId: string) {
  const match = await Match.findOne({ matchId });
  if (!match) throw new Error('Match not found');

  const cycleBalls = await Ball.find({ matchId, gameCycle: match.gameCycle }).sort({ seq: 1 }).lean();
  const currentStats = computeInningsScorecard(cycleBalls as any, match.currentInnings);

  const maxLegalBalls = match.oversPerInnings * 6;
  const inningsEnded = currentStats.wickets >= 10 || currentStats.legalBalls >= maxLegalBalls;

  if (inningsEnded) {
    // Settle predictions for a final partial over when the innings ends by
    // wickets or the innings limit before six legal balls are completed.
    const partialOver = currentStats.currentOver;
    if (currentStats.legalBalls % 6 !== 0) {
      await scoreOverPredictions(
        matchId,
        match.gameCycle,
        match.currentInnings,
        partialOver,
        currentStats.overRuns[partialOver] || 0
      );
    }
    // G2: Non-blocking AI innings summary with 3 highlights
    const battingTeam = match.currentInnings === 1 ? match.teamA : match.teamB;
    generateInningsSummary(battingTeam, currentStats)
      .then(async (highlights) => {
        await Match.updateOne({ matchId }, { $set: { inningsSummary: highlights } });
        wsHub.broadcastEvent(matchId, {
          type: 'innings_summary',
          matchId,
          innings: match.currentInnings,
          highlights,
        });
      })
      .catch(() => {});

    if (match.currentInnings === 1) {
      match.currentInnings = 2;
      await match.save();
    } else {
      match.gameCycle += 1;
      match.currentInnings = 1;
      match.inningsSummary = [];
      await match.save();
    }
    return simulateNextBall(matchId);
  }

  const outcome = rollOutcome();
  const nextLegalCount = currentStats.legalBalls + (outcome.isLegal ? 1 : 0);
  const over = Math.floor(currentStats.legalBalls / 6);
  const ballInOver = outcome.isLegal ? ((nextLegalCount - 1) % 6) + 1 : (currentStats.legalBalls % 6) + 1;

  const batters = match.currentInnings === 1 ? TEAM_A_BATTERS : TEAM_B_BATTERS;
  const bowlers = match.currentInnings === 1 ? TEAM_B_BOWLERS : TEAM_A_BOWLERS;
  const batter = batters[Math.min(currentStats.wickets, batters.length - 1)];
  const bowler = bowlers[over % bowlers.length];

  const updatedMatch = await Match.findOneAndUpdate(
    { matchId },
    { $inc: { lastSeq: 1 } },
    { new: true }
  );
  const seq = updatedMatch!.lastSeq;

  const ball = await Ball.create({
    matchId,
    gameCycle: match.gameCycle,
    seq,
    innings: match.currentInnings,
    over,
    ballInOver,
    isLegal: outcome.isLegal,
    runsOffBat: outcome.runsOffBat,
    extras: outcome.extras,
    extraType: outcome.extraType,
    totalRuns: outcome.runsOffBat + outcome.extras,
    isWicket: outcome.isWicket,
    wicketType: outcome.wicketType,
    batter,
    bowler,
  });

  const updatedBalls = [...cycleBalls, ball.toObject()];
  const scorecard = computeInningsScorecard(updatedBalls as any, match.currentInnings);

  // 1. Broadcast immediately (<100ms, never blocked by AI)
  wsHub.broadcastBall(matchId, ball, scorecard);

  // 2. Async AI commentary (only invoke LLM if fans are connected to conserve free-tier quota)
  const useLlm = wsHub.getClientCount(matchId) > 0;
  generateBallCommentary(ball.toObject() as any, useLlm)
    .then(async (commentary) => {
      await Ball.updateOne({ matchId, seq }, { $set: { commentary } });
      wsHub.broadcastEvent(matchId, { type: 'commentary', matchId, seq, commentary });
    })
    .catch(() => {});

  // 3. Score predictions when an over completes
  if (outcome.isLegal && nextLegalCount % 6 === 0) {
    const overRuns = updatedBalls
      .filter((b: any) => b.innings === match.currentInnings && b.over === over)
      .reduce((sum: number, b: any) => sum + b.totalRuns, 0);
    await scoreOverPredictions(matchId, match.gameCycle, match.currentInnings, over, overRuns);
  }

  return { ball, scorecard };
}

export function startDemoLoop(intervalMs = 3000) {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await simulateNextBall('demo');
    } catch (err) {
      console.error('Demo simulator tick error:', err);
    } finally {
      running = false;
    }
  }, intervalMs);
}
