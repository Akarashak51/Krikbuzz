# Krikbuzz Live

**A real-time cricket match centre with AI features, fan predictions, live chat, and a responsive day/night interface.**

![Krikbuzz Live preview](docs/krikbuzz-live-screenshot.png)

## What it does

- Live demo match scorecard with runs, wickets, legal-ball overs, run rate, batter and bowler stats, and ball-by-ball commentary.
- WebSocket delivery with increasing sequence numbers and replay after reconnect.
- Fan and admin accounts, password hashing, JWT sessions, and server-side admin checks.
- Over-by-over run predictions, locking, scoring, and leaderboard.
- Moderated fan chat with a five-message-per-ten-second limit, plus quick emoji reactions.
- Match Q&A grounded in stored scorecard data, optional Gemini commentary and moderation, and innings highlights.
- Country/team cheer banner for sixes and wickets, offline scorecard cache, voice question input, and wicket notifications.
- Persistent day/night theme preference.

## Stack

- **Client:** React 18, TypeScript, Vite, Tailwind CSS
- **Server:** Node.js, Express, TypeScript, `ws`
- **Data:** MongoDB with Mongoose
- **Optional services:** Gemini API and Redis Pub/Sub

## Requirements

- Node.js 20 or newer and npm
- MongoDB local or MongoDB Atlas
- Optional: Gemini API key for live AI responses; fallback behavior is provided when it is omitted
- Optional: Redis URL for multi-instance WebSocket fan-out

## Local setup

1. Install dependencies from the repository root:

   ```bash
   npm run install:all
   ```

2. Create `server/.env` from the template (PowerShell):

   ```powershell
   Copy-Item server/.env.example server/.env
   ```

3. Set `MONGODB_URI` to a working database URI and replace `JWT_SECRET` with a long random secret. Never commit `.env` or publish database credentials. Add `GEMINI_API_KEY` and `REDIS_URL` only if you use those services.

4. Start the API and client in separate terminals:

   ```bash
   npm run dev:server
   npm run dev:client
   ```

5. Open `http://localhost:5173`. The API and WebSocket server use port `4000` by default. If that port is occupied, stop the other process or set a free `PORT` in `server/.env`.

The server seeds demo fan/admin accounts for local walkthroughs. Their credentials are defined in `server/src/index.ts`; do not enable these known credentials in a public production deployment. Configure a secure production admin provisioning path first.

## Commands

| Command | Description |
| --- | --- |
| `npm run dev:server` | Start the API, WebSocket hub, and demo simulator |
| `npm run dev:client` | Start the Vite client |
| `npm run build` | Build client and server for production |
| `npm run test:unit` | Run scorecard and prediction unit tests |
| `npm run test:contract` | Run API, auth, chat, and WebSocket contract/load checks against `http://localhost:4000` |

Start the server before running the contract suite. The suite creates test users and posts chat messages to the configured database.

## API overview

- `GET /api/health`
- `POST /api/auth/signup`, `POST /api/auth/login`
- `GET /api/matches`, `GET /api/matches/:id/balls?since=<seq>`
- `WS /ws?matchId=<id>&since=<seq>`
- Prediction, leaderboard, chat, and Ask the Match routes under `/api/matches/:id`
- `POST /api/matches/:id/simulate` (admin only)

See `ARCHITECTURE.md` and the route source for request details.

## Production deployment

The included `Dockerfile` builds the client and server into one container. Configure these environment variables in your hosting platform:

- `MONGODB_URI` — production database URI
- `JWT_SECRET` — high-entropy secret unique to this deployment
- `PORT` — supplied by many hosts; defaults to `4000`
- `CLIENT_ORIGIN` — allowed client origin when cross-origin hosting is used
- `GEMINI_API_KEY` — optional
- `REDIS_URL` — optional, for multi-instance fan-out

Keep one always-on instance for the always-live simulator, or move simulation scheduling to a dedicated worker before scaling multiple app instances. Use the same secure secrets manager for all environments, restrict database access where possible, and verify the deployed health endpoint, WebSocket replay, auth, chat, and simulator before sharing the live link.

### Render

Deploy the repository as a Docker web service using the included `Dockerfile`. Configure `MONGODB_URI`, `JWT_SECRET`, and (optionally) `GEMINI_API_KEY` in Render environment settings. Render supplies `PORT`; the server reads it and serves the built client, API, and WebSocket from the same origin. Keep the service running continuously so the demo simulator continues to advance. After deployment, verify `/api/health`, `/api/matches`, the WebSocket feed, and authentication.

## Project status

The local client/server production build, unit suite, and API/WebSocket contract/load suite passed during development. Re-run them after changing configuration and verify all behavior on the deployed environment.
