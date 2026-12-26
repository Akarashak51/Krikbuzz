import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeInningsScorecard, formatOvers, scorePredictionBucket, BallLike } from '../services/scorecard';

describe('Scorecard & Prediction Engine', () => {
  it('formats overs from legal balls only', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(14), '2.2');
  });

  it('computes runs, wickets, legal balls, and run rate accurately with extras', () => {
    const balls: BallLike[] = [
      { seq: 1, innings: 1, over: 0, ballInOver: 1, isLegal: true, runsOffBat: 4, extras: 0, extraType: 'none', totalRuns: 4, isWicket: false, batter: 'V. Kohli', bowler: 'M. Starc' },
      { seq: 2, innings: 1, over: 0, ballInOver: 2, isLegal: false, runsOffBat: 0, extras: 1, extraType: 'wide', totalRuns: 1, isWicket: false, batter: 'V. Kohli', bowler: 'M. Starc' },
      { seq: 3, innings: 1, over: 0, ballInOver: 2, isLegal: true, runsOffBat: 6, extras: 0, extraType: 'none', totalRuns: 6, isWicket: false, batter: 'V. Kohli', bowler: 'M. Starc' },
      { seq: 4, innings: 1, over: 0, ballInOver: 3, isLegal: true, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: true, wicketType: 'bowled', batter: 'V. Kohli', bowler: 'M. Starc' },
    ];
    const sc = computeInningsScorecard(balls, 1);
    assert.equal(sc.runs, 11);
    assert.equal(sc.wickets, 1);
    assert.equal(sc.legalBalls, 3);
    assert.equal(sc.overs, '0.3');
    assert.equal(sc.runRate, 22);
    assert.equal(sc.batters[0].runs, 10);
    assert.equal(sc.batters[0].balls, 3); // wide excluded from batter balls
    assert.equal(sc.bowlers[0].wickets, 1);
  });

  it('scores predictions 10 for exact, 3 for adjacent, 0 for far', () => {
    assert.equal(scorePredictionBucket('0-5', 4), 10);
    assert.equal(scorePredictionBucket('6-10', 4), 3);
    assert.equal(scorePredictionBucket('11+', 4), 0);
    assert.equal(scorePredictionBucket('11+', 9), 3);
    assert.equal(scorePredictionBucket('11+', 15), 10);
  });
});
