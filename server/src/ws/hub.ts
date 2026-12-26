import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { URL } from 'url';
import Redis from 'ioredis';
import { Ball, IBall } from '../models';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  status: 'replaying' | 'live';
  lastSentSeq: number;
  buffer: Array<{ seq: number; raw: string }>;
}

const REDIS_CHANNEL = 'krikbuzz:ws:fanout';

class MatchWsHub {
  private wss: WebSocketServer | null = null;
  private rooms = new Map<string, Set<ClientState>>();
  private pub: Redis | null = null;
  private sub: Redis | null = null;

  attach(server: HttpServer) {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.initRedisIfConfigured();

    this.wss.on('connection', async (ws, req) => {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const matchId = url.searchParams.get('matchId') || 'demo';
      const sinceParam = url.searchParams.get('since');
      const since =
        sinceParam !== null && sinceParam !== '' && !Number.isNaN(Number(sinceParam))
          ? Number(sinceParam)
          : null;

      const client: ClientState = {
        ws,
        matchId,
        status: since !== null ? 'replaying' : 'live',
        lastSentSeq: since ?? 0,
        buffer: [],
      };

      if (!this.rooms.has(matchId)) this.rooms.set(matchId, new Set());
      this.rooms.get(matchId)!.add(client);

      ws.on('close', () => {
        this.rooms.get(matchId)?.delete(client);
      });

      ws.on('error', () => {
        this.rooms.get(matchId)?.delete(client);
      });

      if (since !== null) {
        try {
          const missed = await Ball.find({ matchId, seq: { $gt: since } })
            .sort({ seq: 1 })
            .lean();

          for (const ball of missed) {
            if (ws.readyState !== WebSocket.OPEN) return;
            ws.send(JSON.stringify(this.formatBallMessage(ball as unknown as Partial<IBall>)));
            client.lastSentSeq = ball.seq;
          }

          for (const queued of client.buffer) {
            if (ws.readyState !== WebSocket.OPEN) return;
            if (queued.seq > client.lastSentSeq) {
              ws.send(queued.raw);
              client.lastSentSeq = queued.seq;
            }
          }
          client.buffer = [];
          client.status = 'live';
        } catch (err) {
          console.error('WS replay error:', err);
          client.status = 'live';
        }
      }
    });
  }

  private initRedisIfConfigured() {
    const redisUrl = process.env.REDIS_URL?.trim();
    if (!redisUrl) return;
    try {
      this.pub = new Redis(redisUrl);
      this.sub = new Redis(redisUrl);
      this.sub.subscribe(REDIS_CHANNEL);
      this.sub.on('message', (_ch, msg) => {
        try {
          const parsed = JSON.parse(msg) as { matchId: string; seq?: number; raw: string };
          this.deliverLocal(parsed.matchId, parsed.raw, parsed.seq);
        } catch {
          // ignore malformed pub/sub message
        }
      });
      console.log('Redis Pub/Sub enabled for WebSocket fan-out (G1)');
    } catch (err) {
      console.warn('Redis init failed, continuing in single-node mode:', err);
      this.pub = null;
      this.sub = null;
    }
  }

  getClientCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  private formatBallMessage(ball: Partial<IBall>) {
    return {
      type: 'ball',
      seq: ball.seq,
      matchId: ball.matchId,
      gameCycle: ball.gameCycle,
      innings: ball.innings,
      over: ball.over,
      ballInOver: ball.ballInOver,
      isLegal: ball.isLegal,
      runsOffBat: ball.runsOffBat,
      extras: ball.extras,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      batter: ball.batter,
      bowler: ball.bowler,
      commentary: ball.commentary,
      createdAt: ball.createdAt,
    };
  }

  private deliverLocal(matchId: string, raw: string, seq?: number) {
    const clients = this.rooms.get(matchId);
    if (!clients || clients.size === 0) return;

    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      if (typeof seq === 'number') {
        if (client.status === 'replaying') {
          client.buffer.push({ seq, raw });
        } else if (seq > client.lastSentSeq) {
          client.ws.send(raw);
          client.lastSentSeq = seq;
        }
      } else {
        client.ws.send(raw);
      }
    }
  }

  broadcastBall(matchId: string, ball: IBall, scorecard: unknown) {
    const raw = JSON.stringify({
      ...this.formatBallMessage(ball as unknown as Partial<IBall>),
      scorecard,
    });
    if (this.pub) {
      this.pub.publish(REDIS_CHANNEL, JSON.stringify({ matchId, seq: ball.seq, raw }));
    } else {
      this.deliverLocal(matchId, raw, ball.seq);
    }
  }

  broadcastEvent(matchId: string, payload: Record<string, unknown>) {
    const raw = JSON.stringify(payload);
    if (this.pub) {
      this.pub.publish(REDIS_CHANNEL, JSON.stringify({ matchId, raw }));
    } else {
      this.deliverLocal(matchId, raw);
    }
  }
}

export const wsHub = new MatchWsHub();
