# Backly

A distraction-free YouTube study app. Add a video or playlist under a subject, watch it in a clean player, and earn XP, levels and streaks as you clear videos.

**Stack:** React 19 + plain CSS (Vite) · Express 5 + Node 22 · SQLite (`better-sqlite3`).

## Setup

```bash
cd server && cp .env.example .env && npm install
cd ../client && npm install
```

Edit `server/.env`:

| Variable | Notes |
|---|---|
| `JWT_SECRET` | Required in production (32+ chars): `openssl rand -hex 32` |
| `YOUTUBE_API_KEY` | YouTube Data API v3 key. **Needed for playlists and video durations.** Without it, single videos still work (via oEmbed); durations fill in when first played. |
| `CLIENT_ORIGIN` | Dev client origin (default `http://localhost:5173`) |
| `DATABASE_PATH` | Defaults to `server/data/backly.db` |
| `COOKIE_SECURE`, `TRUST_PROXY` | Set for HTTPS / reverse proxy deployments |
| `MAX_PLAYLIST_VIDEOS` | Playlist import cap (default 200) |

## Run (development)

```bash
cd server && npm run dev     # API on :3001
cd client && npm run dev     # app on :5173 (proxies /api)
```

## Run (production)

```bash
cd client && npm run build
cd ../server && NODE_ENV=production JWT_SECRET=... YOUTUBE_API_KEY=... npm start
```

Express serves `client/dist` and the API on one port. Serve it over HTTPS.

## Tests

```bash
cd server && npm test
```

## Rules

- **XP:** 20 per completed video, 10 per cleared daily goal, 100 XP per level.
- XP for a given YouTube video is paid once per user (re-adding or deleting never farms XP). XP is never removed.
- **Streak:** a day counts when you watch at least 60 s or clear a video. Goals alone don't count. Your streak stays alive until the day ends. "Today" uses your browser's time zone.
- **Goals:** up to 10 per day, only today's can be cleared, and cleared goals can't be deleted.
- **Tiles:** one tile per video (subjects over 40 videos group into 40 tiles).
- Videos auto-complete at 95% watched, or use "Mark as cleared".

## API (all under `/api`, cookie auth)

- `POST /auth/signup|login|logout`, `GET /auth/me`
- `GET /subjects`, `POST /subjects/import`, `GET|PATCH|DELETE /subjects/:id`
- `PUT /videos/:id/progress`, `POST /videos/:id/complete`, `DELETE /videos/:id`
- `GET|POST /goals`, `POST /goals/:id/complete`, `DELETE /goals/:id`
- `GET /stats/dashboard?range=7|30|90`, `GET /stats/activity`

## Known limits

- Auto-complete can be triggered by seeking to the end.
- Private, deleted, live and non-embeddable videos are skipped on import.
