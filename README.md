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

## Feature status

| Requirement | Status | Notes |
| --- | --- | --- |
| Auth and roles | Implemented | JWT auth, bcrypt hashes, public signup creates fans, admin route is role-protected. Production demo accounts are disabled. |
| Live feed and scorecard | Implemented | Stored sequenced deliveries, legal-ball overs, run rate, team scorecards. |
| WebSocket and replay | Implemented | `/ws` fans out balls and replays deliveries after the client’s last sequence. |
| Predictions and leaderboard | Implemented | One pick per user/over, over locking, 10/3/0 scoring. |
| Fan chat | Implemented | AI/deterministic moderation and five accepted posts per ten seconds per process. |
| AI commentary and Q&A | Implemented with limits | Gemini is optional; deterministic fallback is used without a key. LLM answers are prompted to use the scorecard snapshot, but model output is not independently fact-checked. |
| Redis WebSocket fan-out | Optional | Enabled with `REDIS_URL`; chat rate limiting is currently process-local. |
| PWA, voice ask, wicket alerts | Implemented | Browser support and permission are required for voice and notifications. |

## Local walkthrough accounts

These accounts are seeded only when `NODE_ENV` is not `production`:

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@krikbuzz.live` | `Admin@123` |
| Fan | `fan@krikbuzz.live` | `Fan@123` |

Do not use these credentials in a public deployment. Production startup skips demo account seeding; provision an administrator securely before testing admin-only actions.

## AI usage log

- Gemini can generate one ball-data-only commentary line, moderate chat messages, answer match questions from a stored scorecard snapshot, and create innings highlights.
- Calls have a timeout and deterministic fallback behavior so commentary does not block ball broadcasts.
- The scorecard and fallback answers are computed by server code from persisted deliveries. Gemini responses are instructed to stay within that supplied data, but are not independently validated after generation.
- AI assistance was used for implementation and documentation; the code and behavior should be reviewed and understood by the submitter for the walkthrough.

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
- `POST /api/matches/:id/predictions` with `{ innings, over, bucket }`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` with `{ text }`
- `POST /api/matches/:id/ask` with `{ question }` → `{ answer }`
- `POST /api/matches/:id/simulate` (admin only)
- `GET /api/matches/:id/scorecard?innings=1|2` (additional team scorecard route)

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

The local client/server production build, unit suite, and API/WebSocket contract/load suite passed during development. The Render deployment was checked for production assets, manifest, health, match data, sequence progression, and a live WebSocket ball. Re-run tests after configuration changes and verify auth, predictions, chat, AI, and admin provisioning on the deployed environment.
