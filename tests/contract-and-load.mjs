/**
 * Automated Contract + 50-Client WebSocket Latency & Replay Test
 * Usage:
 *   BASE_URL=http://localhost:4000 node tests/contract-and-load.mjs
 *   BASE_URL=https://your-live-app.up.railway.app node tests/contract-and-load.mjs
 */
import assert from 'node:assert/strict';

const BASE = (process.env.BASE_URL || 'http://localhost:4000').replace(/\/$/, '');
const WS_BASE = BASE.replace(/^http/, 'ws');

async function req(path, opts = {}, token) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  console.log(`Testing Krikbuzz Live contract against: ${BASE}`);

  // 1. Health
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  console.log('✓ GET /api/health');

  // 2. Signup + Login + RBAC
  const email = `tester_${Date.now()}@krikbuzz.live`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'Password123', name: 'Contract Tester' }),
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  const fanToken = signup.data.token;

  const fanSim = await req('/api/matches/demo/simulate', { method: 'POST' }, fanToken);
  assert.equal(fanSim.status, 403, 'Fan must not be allowed to call /simulate');

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'Admin@123' }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;
  console.log('✓ Auth signup, login & RBAC (403 for fan)');

  // 3. Matches & Balls
  const matches = await req('/api/matches');
  assert.equal(matches.status, 200);
  const demo = matches.data.matches.find((m) => m.matchId === 'demo');
  assert.ok(demo, 'demo match must exist');

  const balls = await req('/api/matches/demo/balls?since=0');
  assert.equal(balls.status, 200);
  assert.ok(Array.isArray(balls.data.balls));
  console.log(`✓ GET /api/matches & /balls (lastSeq=${demo.lastSeq})`);

  // 4. Predictions: valid + duplicate 409
  const targetOver = Math.min(demo.scorecard.currentOver + 2, demo.oversPerInnings - 1);
  if (targetOver > demo.scorecard.currentOver) {
    const p1 = await req(
      '/api/matches/demo/predictions',
      { method: 'POST', body: JSON.stringify({ innings: demo.currentInnings, over: targetOver, bucket: '6-10' }) },
      fanToken
    );
    assert.equal(p1.status, 201);

    const p2 = await req(
      '/api/matches/demo/predictions',
      { method: 'POST', body: JSON.stringify({ innings: demo.currentInnings, over: targetOver, bucket: '0-5' }) },
      fanToken
    );
    assert.equal(p2.status, 409, 'Duplicate prediction must return 409');
    console.log('✓ Predictions creation & duplicate 409 guard');
  }

  // 5. Leaderboard
  const lb = await req('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.data.leaderboard));
  console.log('✓ GET /api/matches/demo/leaderboard');

  // 6. Chat AI Moderation (422) & Rate Limit (429)
  const badChat = await req(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'You are a fucking idiot' }) },
    fanToken
  );
  assert.equal(badChat.status, 422, 'Abusive chat must return HTTP 422');
  console.log('✓ Chat AI moderation blocks abuse with HTTP 422');

  for (let i = 1; i <= 5; i++) {
    const okChat = await req(
      '/api/matches/demo/chat',
      { method: 'POST', body: JSON.stringify({ text: `Great shot #${i}!` }) },
      fanToken
    );
    assert.equal(okChat.status, 201);
  }
  const limited = await req(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'Message 6 should be rate limited' }) },
    fanToken
  );
  assert.equal(limited.status, 429, '6th message in 10s must return HTTP 429');
  console.log('✓ Chat rate limit enforces 5 msgs / 10s (HTTP 429)');

  // 7. Ask the Match
  const ask = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  assert.equal(ask.status, 200);
  assert.ok(typeof ask.data.answer === 'string' && ask.data.answer.length > 0);
  console.log(`✓ POST /api/matches/demo/ask -> "${ask.data.answer}"`);

  // 8. 50-Client WebSocket Fan-Out (<1s) + Reconnect Replay Test
  if (typeof WebSocket === 'undefined') {
    console.log('! Skipping WS load test (requires Node 22+ native WebSocket)');
    return;
  }

  const CLIENT_COUNT = 50;
  const sockets = [];
  const latencies = [];
  let triggerTime = 0;

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo`);
        ws.addEventListener('open', () => {
          sockets.push(ws);
          resolve();
        });
        ws.addEventListener('error', reject);
      })
    )
  );

  const received = new Promise((resolve) => {
    let count = 0;
    for (const ws of sockets) {
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'ball' && triggerTime > 0) {
          latencies.push(Date.now() - triggerTime);
          count++;
          if (count === CLIENT_COUNT) resolve();
        }
      });
    }
  });

  triggerTime = Date.now();
  const sim = await req('/api/matches/demo/simulate', { method: 'POST' }, adminToken);
  assert.equal(sim.status, 201);
  const simulatedSeq = sim.data.ball.seq;

  await Promise.race([
    received,
    new Promise((_, rej) => setTimeout(() => rej(new Error('WS fan-out timed out')), 3000)),
  ]);

  const maxLatency = Math.max(...latencies);
  assert.ok(maxLatency < 1000, `Max fan-out latency ${maxLatency}ms exceeded 1000ms`);
  console.log(`✓ 50-client WS fan-out verified: max=${maxLatency}ms (<1000ms)`);
  sockets.forEach((ws) => ws.close());

  // Reconnect replay test
  const since = Math.max(0, simulatedSeq - 3);
  const replayedSeqs = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${since}`);
    const timer = setTimeout(() => {
      ws.close();
      resolve();
    }, 1000);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'ball') replayedSeqs.push(msg.seq);
    });
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });

  assert.ok(replayedSeqs.includes(simulatedSeq), 'Replay must include missed seq');
  for (let i = 1; i < replayedSeqs.length; i++) {
    assert.ok(replayedSeqs[i] > replayedSeqs[i - 1], 'Replayed seqs must be strictly increasing');
  }
  console.log(`✓ Reconnect replay verified (since=${since} -> got [${replayedSeqs.join(', ')}])`);
  console.log('ALL CONTRACT & LOAD TESTS PASSED!');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
