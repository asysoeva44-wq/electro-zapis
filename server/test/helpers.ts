import type { TelegramSender } from '../src/services/notify';

export class FakeSender implements TelegramSender {
  calls: { chatId: string; text: string }[] = [];
  fail = false;
  async send(chatId: string, text: string): Promise<void> {
    if (this.fail) throw new Error('telegram down');
    this.calls.push({ chatId, text });
  }
}

/** A fixed clock: Moscow is UTC+3, so 09:00Z = 12:00 MSK. */
export const clockAt = (iso: string) => () => new Date(iso);
