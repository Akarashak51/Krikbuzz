# Krikbuzz Live — Architecture & Engineering Trade-Offs

## System Diagram

```text
  [ Mobile / Web PWA Client (React + Vite) ]
        |  HTTPS REST (/api/*)     |  WebSocket (/ws?matchId=demo&since=N)
        v                          v
  +------------------------------------------------------+
  |  Node.js + Express + Native ws Hub (TypeScript)      |
  |  - Auth/RBAC (JWT)      - Sliding-Window Rate Limit  |
  |  - Scorecard Engine     - Always-Live Demo Simulator |
  |  - Async AI Workers     - Gap-Free WS Replay Buffer  |
  +----------+-------------------------------+-----------+
             |                               |
             v                               v (Optional G1)
     [ MongoDB Atlas ]               [ Redis Pub/Sub ]
     - users                         - krikbuzz:ws:fanout
     - matches (monotonic lastSeq)
     - balls (unique: matchId+seq)
     - predictions (unique per over)
     - chatmessages
```

## Data Model & Key Invariants

1. **Strictly Monotonic `seq` Across Infinite Loops:**
   The `demo` match loops forever by incrementing `gameCycle` when innings 2 finishes, while `Match.lastSeq` increments atomically (`$inc: { lastSeq: 1 }`) and **never resets**. Unique index `{ matchId: 1, seq: 1 }` prevents duplicate sequence numbers.
2. **Atomic One-Prediction-Per-Over Enforcement:**
   Unique compound index `{ matchId: 1, gameCycle: 1, userId: 1, innings: 1, over: 1 }` on `predictions` guarantees no double predictions even under concurrent race conditions (MongoDB `E11000` maps cleanly to HTTP `409`).
3. **Deterministic Scorecard:**
   `computeInningsScorecard()` derives runs, wickets, legal-ball overs (`Math.floor(legalBalls / 6) + "." + (legalBalls % 6)`), run rate, batter stats (excluding wides from balls faced), and bowler economy directly from stored deliveries.

## Gap-Free Reconnect Replay (Walkthrough Q1)

When a fan loses mobile network and reconnects to `/ws?matchId=demo&since=42`:
1. The server registers the socket in **`replaying`** state with an in-memory per-socket `buffer[]`.
2. Any live ball broadcast while MongoDB is being queried is pushed into `client.buffer` instead of written immediately.
3. Missed balls (`seq > 42`) are fetched sorted by `seq ASC` and sent in order, updating `client.lastSentSeq`.
4. `client.buffer` is drained (dropping any `seq <= client.lastSentSeq` to prevent duplicates) and the socket switches to **`live`** state.

## Stopping AI Hallucinations (Walkthrough Q2)

- **Commentary (M6a):** Fired asynchronously after the ball is already persisted and broadcast so LLM latency never blocks the `<1s` feed. Prompt receives only the single ball's JSON fields.
- **Ask the Match (M6b):** The backend never asks the LLM to count runs from raw text. Instead, `computeInningsScorecard()` computes exact deterministic totals, batter/bowler tables, and over-by-over runs, and passes **only** that JSON snapshot to Gemini with a strict instruction to refuse any question whose answer is not in the JSON (e.g., stadium weather, umpires, historical records).

## What Breaks First at 100,000 Concurrent Fans? (Walkthrough Q3)

1. **Single-Node WebSocket Fan-Out & Memory:** 100k open sockets exceed single-process file descriptor limits, consume gigabytes of RAM, and stall the Node.js event loop during `ws.send()` loops.
   *Mitigation:* Pre-serialize JSON once per ball (already implemented) and horizontally shard WS gateways behind a L7 load balancer using **Redis Pub/Sub** (implemented via `REDIS_URL` for G1) or NATS/Kafka.
2. **Reconnect Thundering Herd on MongoDB:** A network blip causing 100k fans to reconnect with `?since=N` simultaneously would hammer MongoDB with identical range queries.
   *Mitigation:* Serve recent replay windows (e.g. last 300 balls) from an in-memory/Redis Sorted Set (`ZRANGEBYSCORE`) and only fall back to MongoDB for deep history.
3. **LLM Rate Limits & Tail Latency:** Concurrent `/ask` and `/chat` moderation requests will hit LLM RPM/TPM limits.
   *Mitigation:* Cache identical `/ask` questions per `(matchId, lastSeq)` in Redis, keep fast deterministic moderation pre-filters in front of the LLM, and queue non-critical commentary generation.
