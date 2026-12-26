import { useEffect, useRef, useState } from 'react';
import { wsUrl } from '../lib/api';
import { BallEvent, ChatMsg, InningsScorecard, LeaderboardEntry } from '../types';

interface Handlers {
  onBall: (ball: BallEvent, scorecard?: InningsScorecard) => void;
  onCommentary: (seq: number, commentary: string) => void;
  onChat: (msg: ChatMsg) => void;
  onLeaderboard: (rows: LeaderboardEntry[]) => void;
  onInningsSummary: (highlights: string[]) => void;
}

export function useMatchSocket(matchId: string, lastSeqRef: React.MutableRefObject<number>, handlers: Handlers) {
  const [status, setStatus] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closedByUser = false;
    let retryMs = 800;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closedByUser) return;
      const url = wsUrl(matchId, lastSeqRef.current > 0 ? lastSeqRef.current : undefined);
      ws = new WebSocket(url);

      ws.onopen = () => {
        retryMs = 800;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'ball') {
            if (typeof data.seq === 'number' && data.seq > lastSeqRef.current) {
              lastSeqRef.current = data.seq;
            }
            handlersRef.current.onBall(data, data.scorecard);
          } else if (data.type === 'commentary') {
            handlersRef.current.onCommentary(data.seq, data.commentary);
          } else if (data.type === 'chat' && data.message) {
            handlersRef.current.onChat(data.message);
          } else if (data.type === 'leaderboard' && Array.isArray(data.leaderboard)) {
            handlersRef.current.onLeaderboard(data.leaderboard);
          } else if (data.type === 'innings_summary' && Array.isArray(data.highlights)) {
            handlersRef.current.onInningsSummary(data.highlights);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        setStatus('reconnecting');
        timer = setTimeout(() => {
          retryMs = Math.min(retryMs * 1.6, 8000);
          connect();
        }, retryMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();
    return () => {
      closedByUser = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [matchId, lastSeqRef]);

  return status;
}
