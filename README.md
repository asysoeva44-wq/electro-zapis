# Студия электроэпиляции — онлайн-запись (демо)

Booking demo for an electro-epilation salon: client booking flow at `/` (web or Telegram Mini App) and a mobile-first admin at `/admin` (demo PIN `1234`). All demo data is fictional.

## Commands

```sh
npm install
npm run dev      # API on :3000 (tsx watch) + Vite dev server on :5173 (proxies /api)
npm test         # Vitest: shared engine, server, web
npm run build    # Vite build of the SPA into dist/web
npm start        # production: Express serves the API and dist/web on $PORT
```

With no env vars the server uses embedded PGlite in `data/pglite`, seeds demo data on first start, and runs without the Telegram bot.

## Environment

| Var | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port (Render sets it) |
| `DATABASE_URL` | — | PostgreSQL connection string (Neon in the demo); unset means PGlite |
| `DATA_DIR` | `data/pglite` | PGlite directory when `DATABASE_URL` is unset |
| `TELEGRAM_BOT_TOKEN` | — | Bot token from @BotFather (`BOT_TOKEN` is accepted as a fallback); unset disables the bot |
| `PUBLIC_URL` | `RENDER_EXTERNAL_URL` | Optional public HTTPS URL (e.g. a custom domain). On Render it is not needed: `RENDER_EXTERNAL_URL`, set by Render automatically, is used. With a public URL the bot uses a webhook at `/api/telegram/webhook` and sets the Mini App menu button; without one the bot long-polls |
| `TELEGRAM_WEBHOOK_SECRET` | derived from token | Optional override for the webhook `secret_token` |

See `.env.example`. Deployment: `render.yaml` (Render Blueprint) and the step-by-step guide in `docs/deploy-ru.md`.

## Architecture

- `shared/` — domain constants, Moscow-time helpers and the pure availability/schedule engine, used by both server and web.
- `server/` — Express 5 JSON API (`/api/public/*`, `/api/admin/*`, `/api/health`), repository layer over PostgreSQL (`pg`) or PGlite, seed data.
- `server/src/services/` — bookings (with per-date lock against double booking), schedule/replacements, notifications, reminders every 10 min.
- `server/src/telegram/` — grammY bot (`/start`, `/admin` + PIN), `initData` validation; notifications fall back to in-app when Telegram is off.
- `web/` — React 18 + Vite + Tailwind SPA, served by Express from `dist/web` in production.
