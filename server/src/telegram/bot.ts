import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { Bot, InlineKeyboard, webhookCallback } from 'grammy';
import type { Repo } from '../db/repo';
import type { TelegramSender } from '../services/notify';
import { PinGate } from './pinGate';

export const GREETING =
  'Здравствуйте! Это онлайн-запись в салон электроэпиляции «Апилус». Нажмите кнопку, чтобы выбрать мастера и время.';
export const NO_LINK_NOTE = 'Ссылка на запись появится после публикации приложения';

export interface BotDeps {
  repo: Repo;
  publicUrl: string | null;
  /** Overrides the derived webhook secret (env TELEGRAM_WEBHOOK_SECRET). */
  webhookSecret?: string | null;
}

/** Webhook secret_token: explicit if valid, otherwise derived from the bot token. Only [A-Za-z0-9_-], max 256. */
export function webhookSecretFor(token: string, explicit?: string | null): string {
  if (explicit && /^[A-Za-z0-9_-]{1,256}$/.test(explicit)) return explicit;
  return createHash('sha256').update(token).digest('hex').slice(0, 32);
}

export interface TelegramBot {
  bot: Bot;
  sender: TelegramSender;
  webhook: RequestHandler | null;
  start(): Promise<void>;
}

export function createBot(token: string, deps: BotDeps): TelegramBot {
  const { repo } = deps;
  const publicUrl = deps.publicUrl ? deps.publicUrl.replace(/\/+$/, '') : null;
  const secretToken = webhookSecretFor(token, deps.webhookSecret);
  const bot = new Bot(token);
  const gate = new PinGate();

  bot.command('start', async (ctx) => {
    if (!publicUrl) {
      await ctx.reply(`${GREETING}\n\n${NO_LINK_NOTE}.`);
      return;
    }
    await ctx.reply(GREETING, {
      reply_markup: new InlineKeyboard().webApp('Записаться', publicUrl),
    });
    try {
      await ctx.api.setChatMenuButton({
        chat_id: ctx.chat.id,
        menu_button: { type: 'web_app', text: 'Записаться', web_app: { url: publicUrl } },
      });
    } catch (e) {
      console.error('setChatMenuButton failed', e);
    }
  });

  bot.command('admin', async (ctx) => {
    if (ctx.chat.type !== 'private') {
      await ctx.reply('Подключайте уведомления в личном чате с ботом');
      return;
    }
    if (!gate.begin(String(ctx.chat.id))) {
      await ctx.reply('Слишком много попыток. Попробуйте позже.');
      return;
    }
    await ctx.reply('Введите PIN-код салона');
  });

  bot.on('message:text', async (ctx) => {
    if (ctx.chat.type !== 'private' || ctx.message.text.startsWith('/')) return;
    const chat = String(ctx.chat.id);
    if (!gate.isPending(chat)) return;
    const { adminPin } = await repo.getSettings();
    const result = gate.attempt(chat, ctx.message.text, adminPin);
    if (result === 'ok') {
      await repo.updateSettings({ adminChatId: chat });
      await ctx.reply('Готово! Сюда будут приходить уведомления о новых записях и отменах.');
    } else if (result === 'wrong') {
      await ctx.reply('Неверный PIN');
    } else if (result === 'locked') {
      await ctx.reply('Слишком много попыток. Попробуйте позже.');
    }
  });

  bot.catch((err) => console.error('Ошибка бота', err.error));

  const sender: TelegramSender = {
    async send(chatId, text) {
      await bot.api.sendMessage(chatId, text);
    },
  };

  return {
    bot,
    sender,
    webhook: publicUrl ? webhookCallback(bot, 'express', { secretToken }) : null,
    async start() {
      try {
        if (publicUrl) {
          await bot.api.setWebhook(`${publicUrl}/api/telegram/webhook`, { secret_token: secretToken });
          await bot.api.setChatMenuButton({
            menu_button: { type: 'web_app', text: 'Записаться', web_app: { url: publicUrl } },
          });
        } else {
          await bot.api.deleteWebhook();
          // Long polling runs in the background; start() resolves once the bot is up.
          void bot.start({ drop_pending_updates: true }).catch((e) => console.error('Long polling stopped', e));
        }
      } catch (e) {
        console.error('Не удалось запустить Telegram-бота', e);
      }
    },
  };
}
