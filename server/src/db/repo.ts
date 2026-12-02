import type { Booking, Master, Settings, Shift } from '../../../shared/types';
import { DEFAULT_SETTINGS_SQL, type Db } from './db';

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

type Row = Record<string, any>;

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(v as string).toISOString());

const toMaster = (r: Row): Master => ({
  id: r.id,
  name: r.name,
  doesMale: r.does_male,
  active: r.active,
  sortOrder: r.sort_order,
});

const toShift = (r: Row): Shift => ({ masterId: r.master_id, date: r.date, startMin: r.start_min, endMin: r.end_min });

const toBooking = (r: Row): Booking => ({
  id: r.id,
  masterId: r.master_id,
  secondMasterId: r.second_master_id,
  date: r.date,
  startMin: r.start_min,
  durationMin: r.duration_min,
  zones: typeof r.zones === 'string' ? JSON.parse(r.zones) : r.zones,
  clientName: r.client_name,
  clientPhone: r.client_phone,
  telegramId: r.telegram_id,
  source: r.source,
  status: r.status,
  forced: r.forced,
  adminComment: r.admin_comment,
  createdAt: iso(r.created_at),
});

const toSettings = (r: Row): Settings => ({
  tables: r.tables,
  devices: r.devices,
  openMin: r.open_min,
  closeMin: r.close_min,
  adminPin: r.admin_pin,
  adminChatId: r.admin_chat_id,
});

const toNotification = (r: Row): Notification => ({
  id: r.id,
  recipient: r.recipient,
  bookingId: r.booking_id,
  clientPhone: r.client_phone,
  kind: r.kind,
  text: r.text,
  createdAt: iso(r.created_at),
  readAt: r.read_at ? iso(r.read_at) : null,
});

const MASTER_COLS = { name: 'name', doesMale: 'does_male', active: 'active', sortOrder: 'sort_order' };
const BOOKING_COLS = {
  masterId: 'master_id',
  secondMasterId: 'second_master_id',
  date: 'date',
  startMin: 'start_min',
  durationMin: 'duration_min',
  zones: 'zones',
  clientName: 'client_name',
  clientPhone: 'client_phone',
  telegramId: 'telegram_id',
  source: 'source',
  status: 'status',
  forced: 'forced',
  adminComment: 'admin_comment',
};
const SETTINGS_COLS = {
  tables: 'tables',
  devices: 'devices',
  openMin: 'open_min',
  closeMin: 'close_min',
  adminPin: 'admin_pin',
  adminChatId: 'admin_chat_id',
};

/** Builds "col = $n" assignments for the defined keys of patch; zones is sent as jsonb. */
function setClause(patch: object, cols: Record<string, string>, firstParam: number) {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [key, col] of Object.entries(cols)) {
    const v = (patch as Record<string, unknown>)[key];
    if (v === undefined) continue;
    params.push(key === 'zones' ? JSON.stringify(v) : v);
    sets.push(`${col} = $${firstParam + params.length - 1}${key === 'zones' ? '::jsonb' : ''}`);
  }
  return { sets, params };
}

/** Rows per multi-row INSERT: keeps the bind-parameter count far below Postgres' 65535 limit. */
const INSERT_CHUNK = 500;

/** "($1, $2), ($3, $4)"-style VALUES list for `rows` rows of `width` params; `casts` maps column index to a cast. */
function valuesList(rows: number, width: number, casts: Record<number, string> = {}): string {
  return Array.from(
    { length: rows },
    (_, r) => `(${Array.from({ length: width }, (_, c) => `$${r * width + c + 1}${casts[c] ?? ''}`).join(', ')})`,
  ).join(', ');
}

export class Repo {
  constructor(private db: Db) {}

  /** Runs `fn` in one transaction with a repo bound to it. */
  tx<T>(fn: (repo: Repo) => Promise<T>): Promise<T> {
    return this.db.tx((t) => fn(new Repo(t)));
  }

  // masters
  async listMasters(): Promise<Master[]> {
    return (await this.db.query<Row>('SELECT * FROM masters ORDER BY sort_order, id')).map(toMaster);
  }

  async insertMaster(m: Omit<Master, 'id'>): Promise<Master> {
    const rows = await this.db.query<Row>(
      'INSERT INTO masters (name, does_male, active, sort_order) VALUES ($1, $2, $3, $4) RETURNING *',
      [m.name, m.doesMale, m.active, m.sortOrder],
    );
    return toMaster(rows[0]);
  }

  async updateMaster(id: number, patch: Partial<Omit<Master, 'id'>>): Promise<Master> {
    const { sets, params } = setClause(patch, MASTER_COLS, 2);
    const sql = sets.length
      ? `UPDATE masters SET ${sets.join(', ')} WHERE id = $1 RETURNING *`
      : 'SELECT * FROM masters WHERE id = $1';
    const rows = await this.db.query<Row>(sql, [id, ...params]);
    if (!rows[0]) throw new Error(`Master ${id} not found`);
    return toMaster(rows[0]);
  }

  // shifts
  async shiftsBetween(from: string, to: string): Promise<Shift[]> {
    const rows = await this.db.query<Row>(
      'SELECT * FROM shifts WHERE date >= $1 AND date <= $2 ORDER BY date, master_id',
      [from, to],
    );
    return rows.map(toShift);
  }

  async upsertShift(s: Shift): Promise<void> {
    await this.db.query(
      `INSERT INTO shifts (master_id, date, start_min, end_min) VALUES ($1, $2, $3, $4)
       ON CONFLICT (master_id, date) DO UPDATE SET start_min = EXCLUDED.start_min, end_min = EXCLUDED.end_min`,
      [s.masterId, s.date, s.startMin, s.endMin],
    );
  }

  /** Inserts many new shifts with multi-row INSERTs (no upsert: the rows must not exist yet). */
  async insertShifts(shifts: Shift[]): Promise<void> {
    for (let i = 0; i < shifts.length; i += INSERT_CHUNK) {
      const chunk = shifts.slice(i, i + INSERT_CHUNK);
      await this.db.query(
        `INSERT INTO shifts (master_id, date, start_min, end_min) VALUES ${valuesList(chunk.length, 4)}`,
        chunk.flatMap((s) => [s.masterId, s.date, s.startMin, s.endMin]),
      );
    }
  }

  async deleteShift(masterId: number, date: string): Promise<void> {
    await this.db.query('DELETE FROM shifts WHERE master_id = $1 AND date = $2', [masterId, date]);
  }

  /** Replaces all shifts in the 7 days starting at `monday` with `shifts`. */
  async replaceWeekShifts(monday: string, shifts: Shift[]): Promise<void> {
    const sunday = new Date(Date.parse(`${monday}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);
    await this.db.tx(async (t) => {
      await t.query('DELETE FROM shifts WHERE date >= $1 AND date <= $2', [monday, sunday]);
      for (const s of shifts) await new Repo(t).upsertShift(s);
    });
  }

  // bookings
  async bookingsOn(date: string): Promise<Booking[]> {
    return this.bookingsBetween(date, date);
  }

  async bookingsBetween(from: string, to: string): Promise<Booking[]> {
    const rows = await this.db.query<Row>(
      'SELECT * FROM bookings WHERE date >= $1 AND date <= $2 ORDER BY date, start_min, id',
      [from, to],
    );
    return rows.map(toBooking);
  }

  async bookingById(id: number): Promise<Booking | null> {
    const rows = await this.db.query<Row>('SELECT * FROM bookings WHERE id = $1', [id]);
    return rows[0] ? toBooking(rows[0]) : null;
  }

  async bookingsByPhone(phone: string): Promise<Booking[]> {
    const rows = await this.db.query<Row>(
      'SELECT * FROM bookings WHERE client_phone = $1 ORDER BY date, start_min, id',
      [phone],
    );
    return rows.map(toBooking);
  }

  async insertBooking(b: Omit<Booking, 'id' | 'createdAt'>): Promise<Booking> {
    const rows = await this.db.query<Row>(
      `INSERT INTO bookings (master_id, second_master_id, date, start_min, duration_min, zones, client_name,
         client_phone, telegram_id, source, status, forced, admin_comment)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
      [
        b.masterId, b.secondMasterId, b.date, b.startMin, b.durationMin, JSON.stringify(b.zones), b.clientName,
        b.clientPhone, b.telegramId, b.source, b.status, b.forced, b.adminComment,
      ],
    );
    return toBooking(rows[0]);
  }

  /** Inserts many bookings with multi-row INSERTs; returns them in the given order. */
  async insertBookings(list: Omit<Booking, 'id' | 'createdAt'>[]): Promise<Booking[]> {
    const out: Booking[] = [];
    for (let i = 0; i < list.length; i += INSERT_CHUNK) {
      const chunk = list.slice(i, i + INSERT_CHUNK);
      const rows = await this.db.query<Row>(
        `INSERT INTO bookings (master_id, second_master_id, date, start_min, duration_min, zones, client_name,
           client_phone, telegram_id, source, status, forced, admin_comment)
         VALUES ${valuesList(chunk.length, 13, { 5: '::jsonb' })} RETURNING *`,
        chunk.flatMap((b) => [
          b.masterId, b.secondMasterId, b.date, b.startMin, b.durationMin, JSON.stringify(b.zones), b.clientName,
          b.clientPhone, b.telegramId, b.source, b.status, b.forced, b.adminComment,
        ]),
      );
      // ids come from the sequence in VALUES order, so sorting by id restores the input order
      out.push(...rows.map(toBooking).sort((a, b) => a.id - b.id));
    }
    return out;
  }

  async updateBooking(id: number, patch: Partial<Booking>): Promise<Booking> {
    const { sets, params } = setClause(patch, BOOKING_COLS, 2);
    const sql = sets.length
      ? `UPDATE bookings SET ${sets.join(', ')} WHERE id = $1 RETURNING *`
      : 'SELECT * FROM bookings WHERE id = $1';
    const rows = await this.db.query<Row>(sql, [id, ...params]);
    if (!rows[0]) throw new Error(`Booking ${id} not found`);
    return toBooking(rows[0]);
  }

  /** Active, not yet reminded bookings on `date` (with or without a Telegram id). */
  async dueReminders(date: string): Promise<Booking[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM bookings WHERE date = $1 AND status = 'active' AND reminded_at IS NULL ORDER BY start_min, id`,
      [date],
    );
    return rows.map(toBooking);
  }

  /** Atomically marks the booking as reminded; false if it already was. */
  async claimReminder(id: number): Promise<boolean> {
    const rows = await this.db.query<Row>(
      'UPDATE bookings SET reminded_at = now() WHERE id = $1 AND reminded_at IS NULL RETURNING id',
      [id],
    );
    return rows.length > 0;
  }

  async markReminded(id: number): Promise<void> {
    await this.db.query('UPDATE bookings SET reminded_at = now() WHERE id = $1', [id]);
  }

  // settings
  async getSettings(): Promise<Settings> {
    const rows = await this.db.query<Row>('SELECT * FROM settings WHERE id = 1');
    return toSettings(rows[0]);
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const { sets, params } = setClause(patch, SETTINGS_COLS, 1);
    if (sets.length) await this.db.query(`UPDATE settings SET ${sets.join(', ')} WHERE id = 1`, params);
    return this.getSettings();
  }

  // notifications
  async addNotification(n: {
    recipient: 'client' | 'salon';
    bookingId?: number;
    clientPhone?: string;
    kind: string;
    text: string;
  }): Promise<void> {
    await this.db.query(
      'INSERT INTO notifications (recipient, booking_id, client_phone, kind, text) VALUES ($1, $2, $3, $4, $5)',
      [n.recipient, n.bookingId ?? null, n.clientPhone ?? null, n.kind, n.text],
    );
  }

  async notificationsForPhone(phone: string): Promise<Notification[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM notifications WHERE recipient = 'client' AND client_phone = $1 ORDER BY id DESC`,
      [phone],
    );
    return rows.map(toNotification);
  }

  async salonNotifications(limit = 50): Promise<Notification[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM notifications WHERE recipient = 'salon' ORDER BY id DESC LIMIT $1`,
      [limit],
    );
    return rows.map(toNotification);
  }

  async unreadSalonCount(): Promise<number> {
    const rows = await this.db.query<Row>(
      `SELECT count(*) AS n FROM notifications WHERE recipient = 'salon' AND read_at IS NULL`,
    );
    return Number(rows[0].n);
  }

  async markSalonRead(): Promise<void> {
    await this.db.query(`UPDATE notifications SET read_at = now() WHERE recipient = 'salon' AND read_at IS NULL`);
  }

  /** Truncates all tables and restores the default settings row. */
  async resetAll(): Promise<void> {
    await this.db.tx(async (t) => {
      await t.query('TRUNCATE notifications, bookings, shifts, masters, settings RESTART IDENTITY CASCADE');
      await t.query(DEFAULT_SETTINGS_SQL);
    });
  }
}
