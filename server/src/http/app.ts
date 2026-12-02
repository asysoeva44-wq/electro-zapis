import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { Repo } from '../db/repo';
import { BookingError, type BookingService } from '../services/bookings';
import type { Notifier } from '../services/notify';
import type { ScheduleService } from '../services/schedule';
import { adminRouter } from './admin';
import { publicRouter } from './public';

export interface AppDeps {
  repo: Repo;
  bookings: BookingService;
  schedule: ScheduleService;
  notifier: Notifier;
  verifyTelegram?: (initData: string) => { userId: string; firstName: string } | null;
  webhook?: RequestHandler;
  /** Built web app; defaults to dist/web under the working directory. */
  staticDir?: string;
}

const STATUS: Record<string, number> = { slot_taken: 409, validation: 400, not_found: 404, forbidden: 403 };

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => void res.json({ ok: true }));
  if (deps.webhook) app.post('/api/telegram/webhook', deps.webhook);
  app.use('/api/public', publicRouter(deps));
  app.use('/api/admin', adminRouter(deps));
  app.use('/api', (_req, res) => void res.status(404).json({ error: 'not_found', message: 'Не найдено' }));

  const dir = deps.staticDir ?? path.resolve(process.cwd(), 'dist/web');
  if (existsSync(dir)) {
    app.use(express.static(dir));
    app.get(/.*/, (_req, res) => void res.sendFile(path.join(dir, 'index.html')));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BookingError) {
      res.status(STATUS[err.code] ?? 400).json({ error: err.code, message: err.message, violations: err.violations });
      return;
    }
    // body-parser errors (malformed JSON, too large) carry a 4xx status
    const status = (err as { status?: number }).status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(400).json({ error: 'validation', message: 'Некорректный запрос' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'internal', message: 'Что-то пошло не так' });
  });
  return app;
}
