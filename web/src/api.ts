import type { Violation } from '../../shared/availability';
import type { Booking, Master, Settings, Shift } from '../../shared/types';
import type { ZoneId } from '../../shared/zones';

export type { Violation };

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public violations?: Violation[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Kept across Safari restarts so the owner does not re-enter it; cleared on 401. */
const PIN_KEY = 'adminPin';

export function getAdminPin(): string | null {
  try {
    return localStorage.getItem(PIN_KEY);
  } catch {
    return null;
  }
}

export function setAdminPin(pin: string | null): void {
  try {
    if (pin === null) localStorage.removeItem(PIN_KEY);
    else localStorage.setItem(PIN_KEY, pin);
  } catch {
    /* storage unavailable */
  }
}

async function request<T>(method: string, url: string, body?: unknown, admin = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (admin) {
    const pin = getAdminPin();
    if (pin) headers['x-admin-pin'] = pin;
  }
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network', 'Нет связи с сервером. Проверьте интернет');
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error ?? 'error',
      data?.message ?? 'Что-то пошло не так',
      data?.violations ?? undefined,
    );
  }
  return data as T;
}

type Query = Record<string, string | number | undefined>;

function qs(params: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) p.set(k, String(v));
  return '?' + p.toString();
}

export interface Info {
  salon: { name: string; address: string };
  masters: Master[];
  zones: { id: ZoneId; label: string }[];
  durations: number[];
  horizonDays: number;
}
export interface DayInfo {
  date: string;
  working: boolean;
}
export interface BookingInput {
  masterId: number;
  date: string;
  startMin: number;
  durationMin: number;
  zones: ZoneId[];
  fourHands?: boolean;
  clientName: string;
  clientPhone: string;
}
export interface Notification {
  id: number;
  recipient: 'client' | 'salon';
  bookingId: number | null;
  clientPhone: string | null;
  kind: string;
  text: string;
  createdAt: string;
  readAt: string | null;
}
export type MyBooking = Booking & { masterName?: string; secondMasterName?: string };
export interface MyBookings {
  bookings: MyBooking[];
  notifications: Notification[];
}
export interface WarningItem {
  text: string;
  [k: string]: unknown;
}
export interface AdminDay {
  date: string;
  masters: Master[];
  shifts: Shift[];
  bookings: Booking[];
  /** Integer percent of table-minutes used; may exceed 100. */
  load: number;
  /** Bookings on this day that need a replacement and have not started yet (red blocks). */
  replacementIds: number[];
  /** All upcoming bookings needing a replacement, the same list as the Replacements screen. */
  replacementCount: number;
  warnings: WarningItem[];
  unread: number;
}
export type CheckResult =
  | { ok: true; secondMasterId: number | null }
  | { ok: false; violations: Violation[]; secondMasterId: number | null };
export interface AdminWeek {
  days: string[];
  masters: Master[];
  shifts: Shift[];
  warnings: Record<string, WarningItem[]>;
  replacementCount: number;
}
export interface Replacement {
  booking: Booking;
  candidates: number[];
}

interface SlotQuery {
  masterId: number;
  date: string;
  durationMin: number;
  fourHands?: boolean;
}
const slotQs = (q: SlotQuery) =>
  qs({ masterId: q.masterId, date: q.date, durationMin: q.durationMin, fourHands: q.fourHands ? '1' : undefined });

export const api = {
  public: {
    info: () => request<Info>('GET', '/api/public/info'),
    days: (masterId: number) => request<DayInfo[]>('GET', '/api/public/days' + qs({ masterId })),
    slots: (q: SlotQuery) => request<{ slots: number[] }>('GET', '/api/public/slots' + slotQs(q)),
    createBooking: (input: BookingInput & { tgInitData?: string }) =>
      request<Booking>('POST', '/api/public/bookings', input),
    my: (phone: string) => request<MyBookings>('GET', '/api/public/my' + qs({ phone })),
    cancel: (id: number, phone: string) => request<Booking>('POST', `/api/public/bookings/${id}/cancel`, { phone }),
  },
  admin: {
    login: (pin: string) => request<{ ok: true }>('POST', '/api/admin/login', { pin }),
    day: (date: string) => request<AdminDay>('GET', '/api/admin/day' + qs({ date }), undefined, true),
    check: (b: {
      date: string;
      startMin: number;
      durationMin: number;
      masterId: number;
      fourHands?: boolean;
      secondMasterId?: number | null;
      excludeBookingId?: number | null;
    }) => request<CheckResult>('POST', '/api/admin/check', b, true),
    slots: (q: SlotQuery) => request<{ slots: number[] }>('GET', '/api/admin/slots' + slotQs(q), undefined, true),
    createBooking: (input: BookingInput & { secondMasterId?: number | null; force?: boolean }) =>
      request<Booking>('POST', '/api/admin/bookings', input, true),
    cancel: (id: number) => request<Booking>('POST', `/api/admin/bookings/${id}/cancel`, {}, true),
    reassign: (id: number, patch: { masterId?: number; secondMasterId?: number | null; force?: boolean }) =>
      request<Booking>('POST', `/api/admin/bookings/${id}/reassign`, patch, true),
    week: (monday: string) => request<AdminWeek>('GET', '/api/admin/week' + qs({ monday }), undefined, true),
    setShift: (s: Shift) => request<{ affected: Booking[] }>('PUT', '/api/admin/shifts', s, true),
    removeShift: (masterId: number, date: string) =>
      request<{ affected: Booking[] }>('DELETE', '/api/admin/shifts' + qs({ masterId, date }), undefined, true),
    copyWeek: (monday: string) => request<{ affected: Booking[] }>('POST', '/api/admin/week/copy', { monday }, true),
    replacements: () => request<Replacement[]>('GET', '/api/admin/replacements', undefined, true),
    bulkReassign: (bookingIds: number[], toMasterId: number) =>
      request<{ moved: number[]; skipped: number[] }>('POST', '/api/admin/replacements/bulk', { bookingIds, toMasterId }, true),
    masters: () => request<Master[]>('GET', '/api/admin/masters', undefined, true),
    updateMaster: (id: number, patch: Partial<Omit<Master, 'id'>>) =>
      request<Master>('PATCH', `/api/admin/masters/${id}`, patch, true),
    settings: () => request<Settings>('GET', '/api/admin/settings', undefined, true),
    updateSettings: (patch: Partial<Settings>) => request<Settings>('PATCH', '/api/admin/settings', patch, true),
    notifications: () => request<Notification[]>('GET', '/api/admin/notifications', undefined, true),
    markNotificationsRead: () => request<{ ok: true }>('POST', '/api/admin/notifications/read', {}, true),
    resetDemo: () => request<{ ok: true }>('POST', '/api/admin/reset-demo', {}, true),
  },
};
