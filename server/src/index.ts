import { mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname } from 'node:path';
import { nowMoscow } from '../../shared/time';
import { config } from './config';
import { createDb } from './db/db';
import { Repo } from './db/repo';
import { ensureSeeded } from './db/seed';
import { createApp } from './http/app';
import { BookingService } from './services/bookings';
import { Notifier } from './services/notify';
import { runReminders } from './services/reminders';
import { ScheduleService } from './services/schedule';
import { createBot } from './telegram/bot';
import { validateInitData } from './telegram/initData';

const REMINDER_INTERVAL_MS = 10 * 60 * 1000;

async function main() {
  if (!config.databaseUrl) mkdirSync(dirname(config.dataDir), { recursive: true });
  const db = await createDb({ url: config.databaseUrl, dataDir: config.dataDir });
  const repo = new Repo(db);
  await ensureSeeded(repo, nowMoscow().date);

  // The bot needs the repo and the notifier needs the bot's sender, so the bot is created first.
  const telegram = config.botToken ? createBot(config.botToken, { repo, publicUrl: config.publicUrl, webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || null }) : null;
  if (!telegram) console.log('Telegram-бот выключен: нет TELEGRAM_BOT_TOKEN');

  const notifier = new Notifier(repo, telegram?.sender ?? null);
  const bookings = new BookingService(repo, notifier);
  const schedule = new ScheduleService(repo, bookings);
  const botToken = config.botToken;
  const app = createApp({
    repo,
    bookings,
    schedule,
    notifier,
    verifyTelegram: botToken ? (initData) => validateInitData(initData, botToken) : undefined,
    webhook: telegram?.webhook ?? undefined,
  });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`Сервер запущен: http://localhost:${config.port}`);
    for (const list of Object.values(networkInterfaces())) {
      for (const a of list ?? []) {
        if (a.family === 'IPv4' && !a.internal) console.log(`  в локальной сети: http://${a.address}:${config.port}`);
      }
    }
  });

  void telegram?.start();

  const tick = () =>
    runReminders(repo, notifier, new Date()).catch((e) => console.error('Ошибка рассылки напоминаний', e));
  void tick();
  const timer = setInterval(tick, REMINDER_INTERVAL_MS);

  const shutdown = () => {
    clearInterval(timer);
    server.close(() => {
      db.close().finally(() => process.exit(0));
    });
    server.closeAllConnections();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => {
  console.error('Не удалось запустить сервер', e);
  process.exit(1);
});
