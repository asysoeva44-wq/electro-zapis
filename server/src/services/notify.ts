import type { Booking, Master } from '../../../shared/types';
import { formatDate, formatTime } from '../../../shared/time';
import { ZONES, type ZoneId } from '../../../shared/zones';
import type { Repo } from '../db/repo';

export interface TelegramSender {
  send(chatId: string, text: string): Promise<void>;
}

export const SALON_ADDRESS = 'Земляной вал, 36с2';

function zonesText(zones: ZoneId[]): string {
  return zones
    .map((id) => (id === 'face' ? 'лицо' : (ZONES.find((z) => z.id === id)?.label ?? id).toLowerCase()))
    .join(', ');
}

/** «сб, 12 дек, 14:00» */
const when = (b: Booking) => `${formatDate(b.date)}, ${formatTime(b.startMin)}`;
/** «Анна, сб 12 дек 14:00, Мастер 2» */
const salonLine = (b: Booking, master: Master) =>
  `${b.clientName}, ${formatDate(b.date).replace(',', '')} ${formatTime(b.startMin)}, ${master.name}`;

export class Notifier {
  constructor(
    private repo: Repo,
    private sender: TelegramSender | null,
  ) {}

  bookingCreated(b: Booking, master: Master): Promise<void> {
    return this.toClient(
      b,
      'booking_created',
      `✅ Вы записаны: ${when(b)}, ${master.name}. Зоны: ${zonesText(b.zones)}. Ждём вас: ${SALON_ADDRESS}.`,
    );
  }

  cancelledBySalon(b: Booking): Promise<void> {
    return this.toClient(
      b,
      'cancelled_by_salon',
      `❌ Ваша запись на ${when(b)} отменена салоном. Запишитесь на другое время в боте.`,
    );
  }

  masterChanged(b: Booking, newMaster: Master): Promise<void> {
    return this.toClient(b, 'master_changed', `🔄 Ваш мастер заменён: теперь вас примет ${newMaster.name} (${when(b)}).`);
  }

  reminder(b: Booking, master: Master): Promise<void> {
    return this.toClient(b, 'reminder', `⏰ Напоминаем: завтра в ${formatTime(b.startMin)} вы записаны к ${master.name}.`);
  }

  salonNewBooking(b: Booking, master: Master): Promise<void> {
    return this.toSalon(b, 'salon_new_booking', `🆕 Новая запись: ${salonLine(b, master)}`);
  }

  salonClientCancelled(b: Booking, master: Master): Promise<void> {
    return this.toSalon(b, 'salon_client_cancelled', `🚫 Клиентка отменила: ${salonLine(b, master)}`);
  }

  private async toClient(b: Booking, kind: string, text: string): Promise<void> {
    await this.repo.addNotification({ recipient: 'client', bookingId: b.id, clientPhone: b.clientPhone, kind, text });
    if (b.telegramId) await this.send(b.telegramId, text);
  }

  private async toSalon(b: Booking, kind: string, text: string): Promise<void> {
    await this.repo.addNotification({ recipient: 'salon', bookingId: b.id, kind, text });
    const { adminChatId } = await this.repo.getSettings();
    if (adminChatId) await this.send(adminChatId, text);
  }

  private async send(chatId: string, text: string): Promise<void> {
    if (!this.sender) return;
    try {
      await this.sender.send(chatId, text);
    } catch (e) {
      console.error('telegram send failed', e);
    }
  }
}
