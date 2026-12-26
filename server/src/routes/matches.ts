import { Router } from 'express';
import { Match, Ball, Prediction, ChatMessage, RunsBucket } from '../models';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth';
import { computeInningsScorecard } from '../services/scorecard';
import { simulateNextBall, getLeaderboardData } from '../services/simulator';
import { moderateChatMessage, answerMatchQuestion } from '../services/ai';
import { wsHub } from '../ws/hub';

const router = Router();

// Sliding-window rate limiter for fan chat: 5 messages per 10 seconds per user
const chatRateWindow = new Map<string, number[]>();
const CHAT_LIMIT = 5;
const CHAT_WINDOW_MS = 10_000;

function checkChatRateLimit(userId: string): boolean {
  const now = Date.now();
  const timestamps = (chatRateWindow.get(userId) || []).filter((t) => now - t < CHAT_WINDOW_MS);
  if (timestamps.length >= CHAT_LIMIT) {
    chatRateWindow.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  chatRateWindow.set(userId, timestamps);
  return true;
}

// GET /api/matches
router.get('/', async (_req, res) => {
  try {
    const matches = await Match.find().sort({ createdAt: 1 }).lean();
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const balls = await Ball.find({ matchId: m.matchId, gameCycle: m.gameCycle })
          .sort({ seq: 1 })
          .lean();
        const scorecard = computeInningsScorecard(balls as any, m.currentInnings);
        return {
          id: m.matchId,
          matchId: m.matchId,
          title: m.title,
          teamA: m.teamA,
          teamB: m.teamB,
          oversPerInnings: m.oversPerInnings,
          status: m.status,
          gameCycle: m.gameCycle,
          currentInnings: m.currentInnings,
          lastSeq: m.lastSeq,
          inningsSummary: m.inningsSummary || [],
          scorecard,
        };
      })
    );
    return res.json({ matches: enriched });
  } catch (err) {
    console.error('GET /matches error:', err);
    return res.status(500).json({ error: 'Failed to load matches' });
  }
});

// GET /api/matches/:id/balls?since=<seq>
router.get('/:id/scorecard', async (req, res) => {
  try {
    const innings = Number(req.query.innings);
    if (innings !== 1 && innings !== 2) return res.status(400).json({ error: 'innings must be 1 or 2' });
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const deliveries = await Ball.find({ matchId: match.matchId, gameCycle: match.gameCycle, innings }).sort({ seq: 1 }).lean();
    return res.json({ innings, team: innings === 1 ? match.teamA : match.teamB, scorecard: computeInningsScorecard(deliveries as any, innings) });
  } catch (err) {
    console.error('GET /scorecard error:', err);
    return res.status(500).json({ error: 'Failed to load scorecard' });
  }
});

router.get('/:id/balls', async (req, res) => {
  try {
    const matchId = req.params.id;
    const since = Number(req.query.since ?? 0);
    const filter: Record<string, unknown> = { matchId };
    if (!Number.isNaN(since) && since > 0) {
      filter.seq = { $gt: since };
    }
    const balls = await Ball.find(filter).sort({ seq: 1 }).limit(500).lean();
    return res.json({ balls });
  } catch (err) {
    console.error('GET /balls error:', err);
    return res.status(500).json({ error: 'Failed to load balls' });
  }
});

// POST /api/matches/:id/predictions
router.post('/:id/predictions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const matchId = req.params.id;
    const { innings, over, bucket } = req.body || {};

    const validBuckets: RunsBucket[] = ['0-5', '6-10', '11+'];
    if (![1, 2].includes(Number(innings)) || typeof over !== 'number' || !Number.isInteger(over) || over < 0) {
      return res.status(400).json({ error: 'Valid innings (1 or 2) and integer over (>= 0) are required' });
    }
    if (!validBuckets.includes(bucket)) {
      return res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", or "11+"' });
    }

    const match = await Match.findOne({ matchId });
    if (!match) return res.status(404).json({ error: 'Match not found' });

    if (over >= match.oversPerInnings) {
      return res.status(400).json({ error: `Over must be less than ${match.oversPerInnings}` });
    }

    const cycleBalls = await Ball.find({ matchId, gameCycle: match.gameCycle, innings: Number(innings) }).lean();
    const scorecard = computeInningsScorecard(cycleBalls as any, Number(innings) as 1 | 2);

    // Lock when the over has already started or innings has passed
    if (Number(innings) < match.currentInnings) {
      return res.status(400).json({ error: 'Predictions are locked for completed innings' });
    }
    if (Number(innings) === match.currentInnings && over <= scorecard.currentOver && cycleBalls.length > 0) {
      return res.status(400).json({
        error: `Over ${over + 1} has already started. Predict over ${scorecard.currentOver + 2} or later.`,
      });
    }

    const prediction = await Prediction.create({
      matchId,
      gameCycle: match.gameCycle,
      userId: req.user!.id,
      userName: req.user!.name,
      innings: Number(innings),
      over,
      bucket,
    });

    return res.status(201).json({ prediction });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'You already submitted a prediction for this over' });
    }
    console.error('POST /predictions error:', err);
    return res.status(500).json({ error: 'Failed to save prediction' });
  }
});

// GET /api/matches/:id/predictions/me
router.get('/:id/predictions/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const matchId = req.params.id;
    const predictions = await Prediction.find({ matchId, userId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    return res.json({ predictions });
  } catch {
    return res.status(500).json({ error: 'Failed to load predictions' });
  }
});

// GET /api/matches/:id/leaderboard
router.get('/:id/leaderboard', async (req, res) => {
  try {
    const leaderboard = await getLeaderboardData(req.params.id);
    return res.json({ leaderboard });
  } catch (err) {
    console.error('GET /leaderboard error:', err);
    return res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});

// GET /api/matches/:id/chat
router.get('/:id/chat', async (req, res) => {
  try {
    const messages = await ChatMessage.find({ matchId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.json({ messages: messages.reverse() });
  } catch {
    return res.status(500).json({ error: 'Failed to load chat' });
  }
});

// POST /api/matches/:id/chat
router.post('/:id/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const matchId = req.params.id;
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text is required' });
    if (text.length > 500) return res.status(400).json({ error: 'Message too long (max 500 chars)' });

    const moderation = await moderateChatMessage(text);
    if (!moderation.allowed) {
      return res.status(422).json({ error: moderation.reason || 'Message blocked by moderation' });
    }

    // Rejected content does not consume the fan's posting allowance.
    if (!checkChatRateLimit(req.user!.id)) {
      return res.status(429).json({ error: 'Rate limit exceeded: max 5 messages per 10 seconds' });
    }

    const msg = await ChatMessage.create({
      matchId,
      userId: req.user!.id,
      userName: req.user!.name,
      text,
    });

    const formatted = {
      id: String(msg._id),
      matchId: msg.matchId,
      userId: String(msg.userId),
      userName: msg.userName,
      text: msg.text,
      createdAt: msg.createdAt,
    };

    wsHub.broadcastEvent(matchId, { type: 'chat', matchId, message: formatted });
    return res.status(201).json({ message: formatted });
  } catch (err) {
    console.error('POST /chat error:', err);
    return res.status(500).json({ error: 'Failed to send chat message' });
  }
});

// POST /api/matches/:id/ask
router.post('/:id/ask', async (req, res) => {
  try {
    const matchId = req.params.id;
    const question = String(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ error: 'question is required' });

    const match = await Match.findOne({ matchId }).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const cycleBalls = await Ball.find({ matchId, gameCycle: match.gameCycle })
      .sort({ seq: 1 })
      .lean();

    const snapshot = {
      matchId: match.matchId,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      currentInnings: match.currentInnings,
      innings1: computeInningsScorecard(cycleBalls as any, 1),
      innings2: computeInningsScorecard(cycleBalls as any, 2),
      totalBallsRecorded: cycleBalls.length,
    };

    const answer = await answerMatchQuestion(question, snapshot);
    return res.json({ answer });
  } catch (err) {
    console.error('POST /ask error:', err);
    return res.status(500).json({ error: 'Failed to answer question' });
  }
});

// POST /api/matches/:id/simulate (admin only)
router.post('/:id/simulate', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const result = await simulateNextBall(req.params.id);
    return res.status(201).json(result);
  } catch (err: any) {
    if (err?.message === 'Match not found') {
      return res.status(404).json({ error: 'Match not found' });
    }
    console.error('POST /simulate error:', err);
    return res.status(500).json({ error: 'Simulation failed' });
  }
});

export default router;

