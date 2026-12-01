import type { RequestHandler } from 'express';
import { Bot, InlineKeyboard, webhookCallback } from 'grammy';
import type { Repo } from '../db/repo';
import type { TelegramSender } from '../services/notify';

export const GREETING =
  'Здравствуйте! Это онлайн-запись в салон электроэпиляции «Апилус». Нажмите кнопку, чтобы выбрать мастера и время.';
export const NO_LINK_NOTE = 'Ссылка на запись появится после публикации приложения';

export interface BotDeps {
  repo: Repo;
  publicUrl: string | null;
}

export interface TelegramBot {
  bot: Bot;
  sender: TelegramSender;
  webhook: RequestHandler | null;
  start(): Promise<void>;
}

export function createBot(token: string, deps: BotDeps): TelegramBot {
  const { repo, publicUrl } = deps;
  const bot = new Bot(token);
  /** Chats that have sent /admin and now owe us a PIN (single instance, in memory). */
  const awaitingPin = new Map<number, true>();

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
    awaitingPin.set(ctx.chat.id, true);
    await ctx.reply('Введите PIN-код салона');
  });

  bot.on('message:text', async (ctx) => {
    if (!awaitingPin.has(ctx.chat.id)) return;
    const { adminPin } = await repo.getSettings();
    if (ctx.message.text.trim() === adminPin) {
      awaitingPin.delete(ctx.chat.id);
      await repo.updateSettings({ adminChatId: String(ctx.chat.id) });
      await ctx.reply('Готово! Сюда будут приходить уведомления о новых записях и отменах.');
    } else {
      await ctx.reply('Неверный PIN');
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
    webhook: publicUrl ? webhookCallback(bot, 'express') : null,
    async start() {
      try {
        if (publicUrl) {
          await bot.api.setWebhook(`${publicUrl}/api/telegram/webhook`);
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
