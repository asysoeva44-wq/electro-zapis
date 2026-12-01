import { useEffect, useState } from 'react';
import { formatDate, formatTime, nowMoscow } from '../../../shared/time';
import { api, type Notification } from '../api';
import { useAdmin } from './adminContext';

function when(iso: string): string {
  const t = nowMoscow(new Date(iso));
  return `${formatDate(t.date)}, ${formatTime(t.minutes)}`;
}

/** Salon feed; everything shown is marked read as soon as the screen opens. */
export function Notifications() {
  const { setUnread, onError } = useAdmin();
  const [items, setItems] = useState<Notification[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.admin
      .notifications()
      .then(async (list) => {
        if (cancelled) return;
        setItems(list);
        if (list.some((n) => n.readAt === null)) {
          await api.admin.markNotificationsRead();
          if (!cancelled) setUnread(0);
        }
      })
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [setUnread, onError]);

  if (items === null) return <p className="py-10 text-center text-muted">Загружаем…</p>;
  if (items.length === 0)
    return (
      <p className="mt-4 rounded-2xl bg-pink-50 px-4 py-8 text-center text-muted">
        Пока пусто. Здесь появятся новые записи и отмены от клиенток
      </p>
    );

  const sorted = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <ul className="flex flex-col gap-2 pb-4">
      {sorted.map((n) => {
        const unread = n.readAt === null;
        return (
          <li
            key={n.id}
            className={`rounded-2xl border px-4 py-3 ${unread ? 'border-pink-300 bg-pink-50' : 'border-pink-100 bg-white'}`}
          >
            <div className="flex items-center gap-2 text-xs text-muted">
              {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-pink-500" aria-label="новое" />}
              <span>{when(n.createdAt)}</span>
            </div>
            <p className="mt-1 whitespace-pre-line text-sm">{n.text}</p>
          </li>
        );
      })}
    </ul>
  );
}
