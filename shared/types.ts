import type { ZoneId } from './zones';

export interface Master {
  id: number;
  name: string;
  doesMale: boolean;
  active: boolean;
  sortOrder: number;
}

export interface Shift {
  masterId: number;
  date: string;
  startMin: number;
  endMin: number;
}

export type BookingStatus = 'active' | 'cancelled_salon' | 'cancelled_client';

export interface Booking {
  id: number;
  masterId: number;
  secondMasterId: number | null;
  date: string;
  startMin: number;
  durationMin: number;
  zones: ZoneId[];
  clientName: string;
  clientPhone: string;
  telegramId: string | null;
  source: 'client' | 'admin';
  status: BookingStatus;
  forced: boolean;
  adminComment: string | null;
  createdAt: string;
}

export interface Settings {
  tables: number;
  devices: number;
  openMin: number;
  closeMin: number;
  adminPin: string;
  adminChatId: string | null;
}
