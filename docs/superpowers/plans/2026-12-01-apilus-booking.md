# Apilus Booking MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Demo online-booking system for an electro-epilation salon: client booking (web + Telegram Mini App), mobile-first admin for the owner (diary, timesheet, replacements), Telegram notifications, deployable for free on Render + Neon.

**Architecture:** One Node/TypeScript repo. `shared/` holds domain constants and the pure availability engine (used by server and web). `server/` is Express + PostgreSQL (pg in prod, PGlite locally/tests) + grammY bot. `web/` is a React SPA (client flow at `/`, admin at `/admin`) built by Vite and served by Express.

**Tech Stack:** Node 24, TypeScript, tsx, Express 5, pg, @electric-sql/pglite, grammY, React 18, react-router-dom 6, Vite 5, Tailwind CSS 3, Vitest, supertest, @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-12-01-apilus-booking-design.md` (read it before any task).

## Global Constraints

- All UI copy in Russian. Dates shown like «пн, 12 дек». Times «14:00».
- All date/time logic in `Europe/Moscow` regardless of server TZ (Render runs UTC). Dates are `YYYY-MM-DD` strings, times are integer minutes from midnight.
- Time grid step: 30 minutes. Durations: 30, 60, 90, 120, 150, 180, 210, 240 min; default 60. If zones include `full_body` → only ≥180, show «Всё тело — минимум 3 часа».
- Defaults: 4 tables, 4 devices, salon hours 9:00–21:00, admin PIN `1234`, booking horizon 14 days.
- Masters (seed): «Мастер 1»…«Мастер 5», «Патимат»; male epilation: Мастер 2 and Мастер 4.
- Zones (ids → labels): `face` Лицо (усики, подбородок) · `hairline` Линия роста волос · `armpits` Подмышки · `bikini` Глубокое бикини · `legs_upper` Ноги выше колена · `legs_lower` Ноги ниже колена · `arms` Руки · `toes` Пальцы ног · `full_body` Всё тело · `male` Мужская эпиляция (only offered for masters with `doesMale`).
- No prices anywhere. No «call the salon» button for clients.
- Demo banner on client screens: «Демо-версия: можно вводить любые имя и телефон».
- Mobile-first: designed at 390px, works 375–430px with no page-level horizontal scroll; tap targets ≥44px; respect iOS safe-area insets.
- Brand: powder-pink palette from the ELECTRO logo, light background.
- Free hosting only (Render + Neon + cron-job.org). No paid services, no card.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A booking that ends exactly at shift end / salon close is allowed (20:00 + 60 min at a 9–21 shift); one that overruns by 30 min is not — pinned in Task 2.
2. Two clients submitting the same slot at once: exactly one succeeds, the other gets «Это время только что заняли, выберите другое» — pinned in Task 6.
3. Today's slots on a UTC server: slots already past in Moscow time are hidden — pinned in Tasks 1 and 2.
4. Phone typed as `8 964 011-91-19`, `+7 (964) 011-91-19`, `9640119119` is the same client in «Мои записи» — pinned in Task 1 and Task 7.
5. iPhone Safari at 375px: diary columns scroll horizontally inside their container, the page itself does not; bottom tab bar clears the home indicator — pinned in Task 12 (browser check).

---

## File Structure

```
package.json, tsconfig.json, vite.config.ts, tailwind.config.ts, postcss.config.js, vitest.config.ts, render.yaml, .gitignore, .env.example
shared/
  zones.ts          ZONES, DURATIONS, durationOptions(), zone/duration validation
  time.ts           Moscow time helpers, formatting, normalizePhone
  types.ts          Master, Shift, Booking, Settings, Violation, SlotRequest
  availability.ts   checkSlot, freeSlots, pickSecondMaster, tableLoad
  schedule.ts       needsReplacement, overstaffWarnings, weekDates, copyWeekShifts
server/src/
  config.ts         env parsing
  db/db.ts          Db interface + createDb() (pg or PGlite)
  db/schema.sql
  db/repo.ts        Repo: masters, shifts, bookings, settings, notifications
  db/seed.ts        seedDemo(db, today)
  services/lock.ts  withDateLock(date, fn) — in-process async mutex
  services/notify.ts      Notifier, message texts, TelegramSender interface
  services/reminders.ts   runReminders()
  services/bookings.ts    BookingService
  services/schedule.ts    ScheduleService
  http/app.ts       createApp(deps) — express, static web, routes
  http/public.ts    /api/public/*
  http/admin.ts     /api/admin/*
  telegram/initData.ts    validateInitData()
  telegram/bot.ts   createBot(), webhook/polling wiring
  index.ts          bootstrap
server/test/*.test.ts
web/
  index.html (loads telegram-web-app.js)
  src/main.tsx, App.tsx, api.ts, telegram.ts, theme.css
  src/ui/           Button, Sheet (bottom sheet), Chip, DayStrip, Toast, TabBar, DemoBanner
  src/client/       Home, BookingFlow (steps: Master, Zones, Duration, Slot, Contacts, Done), MyBookings
  src/admin/        AdminApp, Login, Diary, BookingSheet, NewBooking, Timesheet, ShiftSheet, Replacements, Masters, Settings, Notifications
docs/deploy-ru.md, docs/memo-patimat.md
```

---

### Task 1: Scaffold + shared constants and time helpers

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.env.example`, `shared/zones.ts`, `shared/time.ts`, `shared/types.ts`
- Test: `shared/zones.test.ts`, `shared/time.test.ts`

**Interfaces:**
- Produces:
  - `type ZoneId = 'face'|'hairline'|'armpits'|'bikini'|'legs_upper'|'legs_lower'|'arms'|'toes'|'full_body'|'male'`; `ZONES: {id: ZoneId; label: string}[]` (order as in Global Constraints)
  - `DURATIONS = [30,60,90,120,150,180,210,240]`, `DEFAULT_DURATION = 60`, `FULL_BODY_MIN = 180`, `STEP = 30`
  - `durationOptions(zones: ZoneId[]): number[]`
  - `validateZones(zones: ZoneId[], masterDoesMale: boolean): string|null` (error text or null; empty list → «Выберите хотя бы одну зону»; `male` without doesMale → «Этот мастер не делает мужскую эпиляцию»)
  - `nowMoscow(now?: Date): {date: string; minutes: number}`
  - `addDays(date: string, n: number): string`, `weekday(date: string): number` (0=Mon…6=Sun), `mondayOf(date: string): string`
  - `formatDate(date: string): string` → «пн, 12 дек»; `formatTime(min: number): string` → «09:30»
  - `normalizePhone(input: string): string|null` → `+7XXXXXXXXXX` or null
  - `types.ts`: `Master {id; name; doesMale; active; sortOrder}`, `Shift {masterId; date; startMin; endMin}`, `BookingStatus = 'active'|'cancelled_salon'|'cancelled_client'`, `Booking {id; masterId; secondMasterId: number|null; date; startMin; durationMin; zones: ZoneId[]; clientName; clientPhone; telegramId: string|null; source: 'client'|'admin'; status; forced: boolean; adminComment: string|null; createdAt: string}`, `Settings {tables; devices; openMin; closeMin; adminPin; adminChatId: string|null}`

- [ ] **Step 1:** `git init`; create `package.json` (`"type": "module"`, scripts `test: vitest run`, deps per Tech Stack), `tsconfig.json` (strict, `moduleResolution: bundler`, `jsx: react-jsx`), `.gitignore` (`node_modules`, `dist`, `data`, `.env`), `.env.example` (`DATABASE_URL=`, `TELEGRAM_BOT_TOKEN=`, `PUBLIC_URL=`, `PORT=3000`). Run `npm install`. Commit spec+plan+scaffold.
- [ ] **Step 2: Write failing tests**

```ts
test('durationOptions', () => {
  expect(durationOptions(['armpits'])).toEqual([30,60,90,120,150,180,210,240]);
  expect(durationOptions(['armpits','full_body'])).toEqual([180,210,240]);
});
test('validateZones', () => {
  expect(validateZones([], true)).toBe('Выберите хотя бы одну зону');
  expect(validateZones(['male'], false)).toBe('Этот мастер не делает мужскую эпиляцию');
  expect(validateZones(['male','face'], true)).toBeNull();
});
test('nowMoscow is UTC+3 regardless of host TZ', () => {
  expect(nowMoscow(new Date('2026-12-01T22:10:00Z'))).toEqual({date: '2026-12-02', minutes: 70});
});
test('calendar helpers', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(weekday('2026-12-07')).toBe(0);           // Monday
  expect(mondayOf('2026-12-06')).toBe('2026-11-30'); // Sunday → previous Monday
  expect(formatDate('2026-12-12')).toBe('сб, 12 дек');
  expect(formatTime(570)).toBe('09:30');
});
test('normalizePhone', () => {
  for (const p of ['8 964 011-91-19', '+7 (964) 011-91-19', '9640119119', '79640119119'])
    expect(normalizePhone(p)).toBe('+79640119119');
  expect(normalizePhone('12345')).toBeNull();
});
```

- [ ] **Step 3:** Run `npx vitest run shared` — expect FAIL (modules missing).
- [ ] **Step 4:** Implement. Use `Intl.DateTimeFormat('ru-RU', {timeZone: 'Europe/Moscow'})` parts for `nowMoscow`; pure string/UTC-date arithmetic for calendar helpers (never local TZ).
- [ ] **Step 5:** Run `npx vitest run shared` — PASS. Commit `feat: shared domain constants and Moscow time helpers`.

### Task 2: Availability engine (pure)

**Files:**
- Create: `shared/availability.ts`
- Test: `shared/availability.test.ts`

**Interfaces:**
- Consumes: Task 1 types and constants.
- Produces:
  - `type DayContext = {date: string; masters: Master[]; shifts: Shift[]; bookings: Booking[]; settings: Settings}` (bookings: any status; engine ignores non-active)
  - `type SlotRequest = {masterId: number; startMin: number; durationMin: number; fourHands: boolean; excludeBookingId?: number; secondMasterId?: number}`
  - `type ViolationCode = 'master_off_shift'|'master_busy'|'no_second_master'|'second_off_shift'|'second_busy'|'no_table'|'no_device'|'outside_hours'|'in_past'`
  - `type Violation = {code: ViolationCode; masterId?: number; message: string}` — message in Russian, e.g. «Все 4 стола заняты», «Мастер 3 не на смене», «Мастер 1 уже занят»
  - `checkSlot(ctx: DayContext, req: SlotRequest, now?: {date: string; minutes: number}): {ok: true; secondMasterId: number|null} | {ok: false; violations: Violation[]; secondMasterId: number|null}`
  - `freeSlots(ctx, req: Omit<SlotRequest,'startMin'>, now?): number[]` — every STEP start within salon hours where `checkSlot` ok
  - `pickSecondMaster(ctx, primaryId: number, startMin: number, durationMin: number): number|null`
  - `tableLoad(ctx): number` — integer percent, may exceed 100
  - `masterBusyMinutes(ctx, masterId): number`

Rules exactly as spec §5.6 and §5.5: per 30-min step over [start, start+duration); an active booking occupies its master(s), 1 table, 1 device (2 if `secondMasterId`). Forced bookings count like any other. If `req.secondMasterId` is given (admin), check that master instead of picking. `pickSecondMaster`: other active masters fully on shift and free over the interval; least `masterBusyMinutes`, tie → lowest `sortOrder`. `tableLoad` = sum over active bookings of durationMin / (tables × (closeMin − openMin)) × 100, rounded.

- [ ] **Step 1: Write failing tests** (build a fixture helper `ctx({shifts, bookings, settings?})` with 6 masters, shifts 540–1260):

```ts
test('free day: slots from 9:00 to 20:00 for 60 min', () => {
  const s = freeSlots(ctx(), {masterId: 1, durationMin: 60, fourHands: false});
  expect(s[0]).toBe(540); expect(s.at(-1)).toBe(1200); expect(s).toHaveLength(23);
});
test('booking ending exactly at shift end allowed, overrun rejected', () => {
  expect(checkSlot(ctx(), {masterId: 1, startMin: 1200, durationMin: 60, fourHands: false}).ok).toBe(true);
  const r = checkSlot(ctx(), {masterId: 1, startMin: 1230, durationMin: 60, fourHands: false});
  expect(r.ok).toBe(false);
});
test('master off shift → master_off_shift', ...);           // no shift row for master 1
test('overlapping own booking → master_busy; cancelled booking ignored', ...);
test('4 tables busy → no_table even if master free', ...);  // 4 bookings of other masters at 12:00
test('devices: 3 normal + 1 four-hands = 5 devices > 4 → no_device for new booking; settings.devices=6 → ok', ...);
test('four hands picks least-loaded free master, tie by sortOrder', ...);
test('four hands with nobody else on shift → no_second_master', ...);
test('today: past slots hidden using Moscow now', () => {
  const s = freeSlots(ctx({date: '2026-12-02'}), {masterId: 1, durationMin: 60, fourHands: false}, {date: '2026-12-02', minutes: 700});
  expect(s[0]).toBe(720);
});
test('excludeBookingId lets admin re-check a booking against itself', ...);
test('tableLoad: four 3h bookings on 4 tables × 12h = 25; cancelled ignored', ...);
```

- [ ] **Step 2:** `npx vitest run shared/availability` — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS. Commit `feat: availability engine with masters, tables and devices`.

### Task 3: Schedule helpers (pure)

**Files:**
- Create: `shared/schedule.ts`
- Test: `shared/schedule.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `weekDates(monday: string): string[]` (7 dates)
  - `copyWeekShifts(shifts: Shift[], fromMonday: string): Shift[]` — shifts of that week shifted +7 days
  - `needsReplacement(b: Booking, shifts: Shift[]): {primary: boolean; second: boolean}` — active booking whose (second) master's shift on that date doesn't cover [start, end)
  - `overstaffWarnings(date: string, shifts: Shift[], settings: Settings): {startMin: number; endMin: number; count: number; limit: number}[]` — merged contiguous 30-min intervals where masters on shift > min(tables, devices); UI text: «Столов не хватит: 5 мастеров на 4 стола, 12:00–15:00»

- [ ] **Step 1: Failing tests:** week of `2026-11-30` → 7 dates ending `2026-12-06`; copy moves `2026-12-01` shift to `2026-12-08` keeping times and ignores shifts outside the week; booking 10:00–11:00 with master shift 12–21 → `{primary: true, second: false}`; cancelled booking → both false; 5 masters on 12:00–15:00 with 4 tables → one warning `{startMin: 720, endMin: 900, count: 5, limit: 4}`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat: schedule helpers`.

### Task 4: Database layer

**Files:**
- Create: `server/src/config.ts`, `server/src/db/db.ts`, `server/src/db/schema.sql`, `server/src/db/repo.ts`
- Test: `server/test/repo.test.ts`

**Interfaces:**
- Produces:
  - `config`: `{port: number; databaseUrl: string|null; botToken: string|null; publicUrl: string|null; dataDir: string}` from env
  - `interface Db { query<T>(sql: string, params?: unknown[]): Promise<T[]>; tx<T>(fn: (db: Db) => Promise<T>): Promise<T>; close(): Promise<void> }`
  - `createDb(opts: {url: string|null; dataDir?: string; memory?: boolean}): Promise<Db>` — `pg.Pool` if url, else PGlite (memory for tests); runs `schema.sql` (idempotent `CREATE TABLE IF NOT EXISTS`)
  - Tables: `masters(id serial, name, does_male, active, sort_order)`, `shifts(master_id, date text, start_min, end_min, PK(master_id,date))`, `bookings(id serial, master_id, second_master_id null, date text, start_min, duration_min, zones jsonb, client_name, client_phone, telegram_id text null, source, status, forced bool, admin_comment null, reminded_at timestamptz null, created_at timestamptz default now())`, `settings(id int PK =1, tables, devices, open_min, close_min, admin_pin, admin_chat_id null)`, `notifications(id serial, recipient 'client'|'salon', booking_id null, client_phone null, kind, text, created_at, read_at null)`
  - `class Repo(db: Db)` with camelCase mapping:
    - `listMasters(): Master[]`, `updateMaster(id, patch: Partial<Omit<Master,'id'>>): Master`
    - `shiftsBetween(from: string, to: string): Shift[]`, `upsertShift(s: Shift)`, `deleteShift(masterId, date)`, `replaceWeekShifts(monday: string, shifts: Shift[])`
    - `bookingsOn(date: string): Booking[]`, `bookingsBetween(from, to): Booking[]`, `bookingById(id): Booking|null`, `bookingsByPhone(phone): Booking[]`, `insertBooking(b: Omit<Booking,'id'|'createdAt'>): Booking`, `updateBooking(id, patch: Partial<Booking>): Booking`, `dueReminders(date: string): Booking[]`, `markReminded(id)`
    - `getSettings(): Settings`, `updateSettings(patch: Partial<Settings>): Settings`
    - `addNotification(n: {recipient; bookingId?; clientPhone?; kind; text}): void`, `notificationsForPhone(phone)`, `salonNotifications(limit=50)`, `unreadSalonCount()`, `markSalonRead()`
    - `resetAll()` — truncates all tables

- [ ] **Step 1: Failing tests** on in-memory PGlite: insert master/shift/booking and read back with identical camelCase objects (zones array round-trip); `bookingsByPhone` returns only that phone; `replaceWeekShifts` deletes the week's old rows and inserts new; `unreadSalonCount` 2 → `markSalonRead` → 0.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat: postgres/pglite db layer and repository`.

### Task 5: Demo seed

**Files:**
- Create: `server/src/db/seed.ts`
- Test: `server/test/seed.test.ts`

**Interfaces:**
- Consumes: `Repo`, Task 2–3 functions.
- Produces: `seedDemo(repo: Repo, today: string): Promise<void>` (call after `resetAll`), `ensureSeeded(repo, today)` (seeds only if no masters).

Content: settings defaults; 6 masters (Global Constraints); shifts for current week + next 2 weeks (5/2 patterns: Мастер 1 пн–пт 9–21, Мастер 2 вт–сб 9–21, Мастер 3 ср–вс 9–21, Мастер 4 пн, чт–вс 9–21, Мастер 5 сб–ср 9–15, Патимат пн–пт 12–18; arrange so exactly one day per week produces an overstaff warning); ~40 bookings over the next 14 days from `today` with fictional Russian names and `+7900…` phones, placed only where `checkSlot` is ok (deterministic seeded PRNG), 2 four-hands bookings, 1 `cancelled_salon`; target day load 50–80%; a few salon notifications («Новая запись: …»).

- [ ] **Step 1: Failing tests:** after seed: 6 masters, two with `doesMale`; every active booking passes `checkSlot` with `excludeBookingId` = itself; ≥35 bookings; exactly 2 with `secondMasterId`; ≥1 overstaff warning in the current week; running `ensureSeeded` twice doesn't duplicate.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat: demo seed data`.

### Task 6: Notifications, bookings and schedule services

**Files:**
- Create: `server/src/services/lock.ts`, `notify.ts`, `bookings.ts`, `schedule.ts`, `reminders.ts`
- Test: `server/test/bookings.test.ts`, `server/test/schedule-service.test.ts`, `server/test/reminders.test.ts`

**Interfaces:**
- Consumes: Repo, shared engine.
- Produces:
  - `interface TelegramSender { send(chatId: string, text: string): Promise<void> }`
  - `class Notifier(repo, sender: TelegramSender|null)`: `bookingCreated(b, master)`, `cancelledBySalon(b)`, `masterChanged(b, newMaster)`, `reminder(b, master)`, `salonNewBooking(b, master)`, `salonClientCancelled(b, master)`. Each writes a notification row; sends via Telegram to `b.telegramId` (client kinds) or `settings.adminChatId` (salon kinds) when present; Telegram errors are logged, never thrown. Texts, e.g.: «✅ Вы записаны: сб, 12 дек, 14:00, Мастер 2. Зоны: подмышки, руки. Ждём вас: Земляной вал, 36с2.» / «❌ Ваша запись на сб, 12 дек, 14:00 отменена салоном. Запишитесь на другое время в боте.» / «🔄 Ваш мастер заменён: теперь вас примет Мастер 3 (сб, 12 дек, 14:00).» / «⏰ Напоминаем: завтра в 14:00 вы записаны к Мастер 2.» / salon: «🆕 Новая запись: Анна, сб 12 дек 14:00, Мастер 2» / «🚫 Клиентка отменила: …».
  - `withDateLock<T>(date: string, fn: () => Promise<T>): Promise<T>`
  - `class BookingError extends Error { code: 'slot_taken'|'validation'|'not_found'|'forbidden'; violations?: Violation[] }`
  - `class BookingService(repo, notifier, clock: () => Date = () => new Date())`:
    - `dayContext(date): Promise<DayContext>`
    - `create(input: {masterId; date; startMin; durationMin; zones; fourHands; clientName; clientPhone; telegramId?: string|null; source: 'client'|'admin'; force?: boolean; secondMasterId?: number}): Promise<Booking>` — normalizes phone, validates zones/duration (`durationOptions`), inside `withDateLock` re-runs `checkSlot`; client: any violation → `BookingError('slot_taken')` with message «Это время только что заняли, выберите другое»; admin without force → `BookingError('validation', violations)`; admin with force → saves `forced: true`. Notifies: client source → `bookingCreated` + `salonNewBooking`; admin source → `bookingCreated` only.
    - `cancelBySalon(id)`, `cancelByClient(id, phone)` (phone must match → else `forbidden`; notifies salon)
    - `reassign(id, patch: {masterId?: number; secondMasterId?: number|null; force?: boolean})` — checks with `excludeBookingId`; notifies `masterChanged` only when primary changes
  - `class ScheduleService(repo, bookings: BookingService)`:
    - `setShift(masterId, date, shift: {startMin; endMin}|null): Promise<{affected: Booking[]}>` — saves immediately; for affected four-hands bookings whose *second* master lost coverage, auto-picks a new second (`pickSecondMaster`), else leaves them affected
    - `copyWeek(fromMonday: string): Promise<{affected: Booking[]}>` — replaces next week with `copyWeekShifts`, then same detection
    - `replacements(fromDate: string): Promise<{booking: Booking; candidates: number[]}[]>` — active future bookings with `needsReplacement`, candidates = masters for whom `checkSlot(..., excludeBookingId)` is ok
    - `bulkReassign(bookingIds: number[], toMasterId: number): Promise<{moved: number[]; skipped: number[]}>`
  - `runReminders(repo, notifier, now: Date)` — if Moscow time ≥ 12:00, send `reminder` for active bookings tomorrow with `reminded_at` null, then mark

- [ ] **Step 1: Failing tests** (PGlite memory + fake sender recording calls):
  - client create → booking saved with normalized phone; 2 notification rows (client + salon); sender called for telegramId
  - concurrency: `Promise.all` of two identical client creates → one fulfilled, one rejected with code `slot_taken` and the Russian message
  - client create in a slot where all 4 tables are taken → `slot_taken`
  - admin create same slot without force → `validation` with `no_table`; with force → saved, `forced: true`
  - `full_body` with 60 min → `validation`
  - `cancelByClient` with `8 9xx…` format of the same phone → ok; other phone → `forbidden`
  - `setShift(master, date, null)` with 2 bookings → `affected` has both, shift row gone, bookings still active
  - second-master loses shift → second reassigned automatically, booking not in `affected`
  - `bulkReassign` moves where target free, skips where busy
  - reminders: at 11:59 Moscow none sent; at 12:00 sent once; second run sends nothing
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat: booking, schedule and notification services`.

### Task 7: HTTP API

**Files:**
- Create: `server/src/http/app.ts`, `public.ts`, `admin.ts`
- Test: `server/test/api.test.ts` (supertest)

**Interfaces:**
- Consumes: services from Task 6; `validateInitData` from Task 8 (inject as `verifyTelegram?: (initData: string) => {userId: string; firstName: string}|null`).
- Produces `createApp(deps: {repo; bookings; schedule; notifier; verifyTelegram?; webhook?: RequestHandler}): express.Express`. JSON errors `{error: code, message, violations?}`; status 409 `slot_taken`, 400 `validation`, 403 `forbidden`, 401 bad PIN, 404.

Public (`/api/public`):
- `GET /info` → `{salon: {name: 'Электроэпиляция Москва Апилус', address: 'Земляной вал, 36с2, Москва'}, masters: Master[] (active), zones: ZONES, durations: DURATIONS, horizonDays: 14}`
- `GET /days?masterId` → `{date: string; working: boolean}[]` for today..+13 (Moscow)
- `GET /slots?masterId&date&durationMin&fourHands=0|1` → `{slots: number[]}`
- `POST /bookings` body create-input + optional `tgInitData` (→ telegramId) → `Booking`
- `GET /my?phone` → `{bookings: Booking[] (newest first, with masterName), notifications}`
- `POST /bookings/:id/cancel` `{phone}`

Admin (`/api/admin`, header `x-admin-pin` must equal settings.adminPin):
- `POST /login {pin}` → `{ok: true}` | 401
- `GET /day?date` → `{date, masters, shifts, bookings, load: number, replacementIds: number[], warnings, unread: number}`
- `POST /check` SlotRequest+date → checkSlot result
- `GET /slots?...` (same as public)
- `POST /bookings` (+`force`, `secondMasterId`), `POST /bookings/:id/cancel`, `POST /bookings/:id/reassign`
- `GET /week?monday` → `{days: string[], masters, shifts, warnings: Record<date, Warning[]>, replacementCount}`
- `PUT /shifts {masterId, date, startMin, endMin}`, `DELETE /shifts?masterId&date` → `{affected}`
- `POST /week/copy {monday}` → `{affected}`
- `GET /replacements`, `POST /replacements/bulk {bookingIds, toMasterId}`
- `GET /masters`, `PATCH /masters/:id`
- `GET /settings`, `PATCH /settings` (tables, devices, openMin, closeMin, adminPin)
- `GET /notifications`, `POST /notifications/read`
- `POST /reset-demo` → resetAll + seedDemo(today)

Other: `GET /api/health` → `{ok: true}`; `POST /api/telegram/webhook` → deps.webhook; static `dist/web` with SPA fallback for non-`/api` GETs.

- [ ] **Step 1: Failing tests:** `/info` lists 6 masters; `/days` returns 14 entries with `working` matching seed; `/slots` returns non-empty for a working day and `[]` for a day off; POST booking → 200, same again → 409 with message; `/my?phone=8 900…` finds booking created with `+7900…`; admin route without PIN → 401; admin forced booking via API → 200 `forced: true`; `DELETE /shifts` returns affected; `/api/health` ok.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat: public and admin HTTP API`.

### Task 8: Telegram bot

**Files:**
- Create: `server/src/telegram/initData.ts`, `server/src/telegram/bot.ts`, `server/src/index.ts`
- Test: `server/test/initData.test.ts`

**Interfaces:**
- Produces:
  - `validateInitData(initData: string, botToken: string, maxAgeSec = 86400, now = Date.now()): {userId: string; firstName: string}|null` — Telegram WebApp algorithm: `secret = HMAC_SHA256(key='WebAppData', botToken)`, `hash = HMAC_SHA256(secret, data_check_string)` where data_check_string = sorted `key=value` pairs (excluding `hash`) joined by `\n`.
  - `createBot(token, deps: {repo; publicUrl: string|null}): {bot; sender: TelegramSender; webhook: RequestHandler|null; start(): Promise<void>}`
    - `/start` → «Здравствуйте! Это онлайн-запись в салон электроэпиляции «Апилус». Нажмите кнопку, чтобы выбрать мастера и время.» + inline `web_app` button «Записаться» → `publicUrl`; sets chat menu button (web_app) to `publicUrl`.
    - `/admin` → «Введите PIN-код салона» ; next text from that chat equal to `settings.adminPin` → save `adminChatId`, reply «Готово! Сюда будут приходить уведомления о новых записях и отменах.»; wrong → «Неверный PIN».
    - `start()`: if `publicUrl` → `setWebhook(publicUrl + '/api/telegram/webhook')`; else long polling.
  - `index.ts`: config → createDb → Repo → `ensureSeeded(today)` → Notifier/services → bot if token → `createApp` → listen on `0.0.0.0:port` → `setInterval(runReminders, 10 min)`; logs URL.
- [ ] **Step 1: Failing tests:** build a valid initData string in the test with a known token (compute hash in test using node:crypto per the algorithm) → returns `{userId, firstName}`; tampered `user` → null; `auth_date` older than maxAge → null.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Then `npx tsx server/src/index.ts` without env → logs listening, `curl localhost:3000/api/health` → `{"ok":true}`. Commit `feat: telegram bot, initData validation, server bootstrap`.

### Task 9: Web scaffold and UI kit

**Files:**
- Create: `vite.config.ts`, `tailwind.config.ts`, `postcss.config.js`, `web/index.html`, `web/src/main.tsx`, `App.tsx`, `api.ts`, `telegram.ts`, `theme.css`, `web/src/ui/*`
- Modify: `package.json` scripts: `dev` (concurrently `tsx watch server/src/index.ts` + `vite`, proxy `/api` → 3000), `build` (`vite build` → `dist/web`), `start` (`tsx server/src/index.ts`)
- Test: `web/src/ui/ui.test.tsx`

**Interfaces:**
- Produces:
  - `api.ts`: typed wrappers for every endpoint in Task 7 (`api.public.*`, `api.admin.*`), admin PIN kept in `sessionStorage` (try/catch) and sent as header; throws `ApiError {status, code, message, violations?}`
  - `telegram.ts`: `tg = window.Telegram?.WebApp`; `initTelegram()` (ready, expand, theme), `tgInitData(): string|null`, `tgUserName(): string|null`, `useTelegramBack(onBack|null)`
  - UI: `Button` (primary/secondary/danger, full width, ≥44px), `Chip` (toggle), `Sheet` (bottom sheet with backdrop, safe-area padding), `DayStrip({days, value, onChange, disabled?: (d)=>boolean})` (horizontal scroll inside itself), `Toast` + `useToast()`, `TabBar` (fixed bottom, safe-area), `DemoBanner`
  - Theme tokens in `theme.css` (`--pink-50…--pink-700`, `--ink`, `--bg`) and Tailwind colors mapped to them; viewport meta `width=device-width, initial-scale=1, viewport-fit=cover`.
  - Routes: `/` Home, `/book` BookingFlow, `/my` MyBookings, `/admin/*` AdminApp.
- [ ] **Step 1: Failing tests:** `Chip` toggles `aria-pressed`; `DayStrip` disabled day button is `disabled`; `Sheet` closed renders nothing.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS; `npm run build` succeeds. Commit `feat: web scaffold, theme and UI kit`.

### Task 10: Client booking flow and «Мои записи»

**Files:**
- Create: `web/src/client/Home.tsx`, `BookingFlow.tsx`, `steps/*.tsx`, `MyBookings.tsx`, `bookingState.ts`
- Test: `web/src/client/bookingState.test.ts`

**Interfaces:**
- Consumes: `api.public.*`, UI kit, `durationOptions`, `validateZones`, `formatDate`, `formatTime`.
- Produces: `bookingState.ts` reducer `reduce(state: Draft, action): Draft` with `Draft = {masterId?; zones: ZoneId[]; fourHands: boolean; durationMin: number; date?; startMin?}`; actions `master`, `toggleZone`, `fourHands`, `duration`, `date`, `slot`. Rules: changing master drops `male` if new master doesn't do it and clears date/slot; adding `full_body` bumps duration <180 to 180; changing zones/duration/fourHands clears slot.

Screens per spec §6.1: Home (logo text ELECTRO, name, address, «Записаться», «Мои записи», DemoBanner) → Master cards (male badge «♂ мужская эпиляция») → Zones (chips; `male` chip only if master doesMale; toggle «В 4 руки» with hint «Второго мастера подберём сами») → Duration (buttons from `durationOptions`; plaque «Всё тело — минимум 3 часа» when full_body) → Day & time (DayStrip of 14 days, non-working disabled; slot grid; empty → «На этот день свободных окон нет») → Contacts (name prefilled from Telegram, phone input mask `+7 (___) ___-__-__`, consent checkbox «Согласна на обработку персональных данных», submit disabled until valid) → Done (summary; in Telegram — «Подтверждение пришло в чат с ботом»). On 409 → toast with message and return to slot step with refreshed slots. Top progress «Шаг 2 из 5», back button (Telegram BackButton inside Telegram). MyBookings: phone form → upcoming/past lists; cancelled red with «Запись отменена салоном» / «Вы отменили запись»; «Отменить» for upcoming active (confirm sheet); tab «Уведомления» listing texts with dates.

- [ ] **Step 1: Failing tests** for reducer: master switch from doesMale to not removes `male`; adding `full_body` with 60 → 180; toggling zone clears `startMin`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement reducer and screens. **Step 4:** PASS; `npm run dev`, walk through the full flow in a browser at 390px, booking appears via `GET /api/public/my`. Commit `feat: client booking flow and my bookings`.

### Task 11: Admin — login, diary, booking card, manual booking, notifications

**Files:**
- Create: `web/src/admin/AdminApp.tsx`, `Login.tsx`, `Diary.tsx`, `BookingSheet.tsx`, `NewBooking.tsx`, `Notifications.tsx`, `diaryLayout.ts`
- Test: `web/src/admin/diaryLayout.test.ts`

**Interfaces:**
- Consumes: `api.admin.*`, UI kit, shared helpers.
- Produces: `diaryLayout(day: AdminDay, openMin, closeMin): {columns: {master: Master; shift: Shift|null; blocks: {booking: Booking; top: number; height: number; role: 'primary'|'second'; alert: 'forced'|'replacement'|null}[]; free: {startMin; endMin}[]}[]}` — px scale 1 min = 1.2px; only masters with a shift that day or with bookings; four-hands booking produces blocks in both columns.

UI per spec §6.2: Login (PIN pad, 4 digits) → AdminApp with TabBar «Ежедневник · Табель · Мастера · Настройки», header with bell + unread badge. Diary: DayStrip (±30 days), load chip «Загрузка столов: 78%» (red >100), plaque «N записей требуют замены» → Replacements, overstaff warning line; columns container `overflow-x-auto` with ~2 columns visible on 390px, sticky time axis; toggle «Все / один мастер» (select). Blocks show time, client name, zones short; red border + reason for `forced`/`replacement`; «4 руки» tag. Tap → BookingSheet: details, phone `tel:` link, actions «Отменить запись» (confirm → toast «Клиентке отправлено уведомление»), «Сменить мастера», «Сменить второго мастера» (lists masters; free ones first; busy ones show violation text and «Всё равно» button). «+» FAB → NewBooking: same steps as client (reuse step components) but slot step lists all grid times, free ones highlighted; choosing a non-free time calls `/check` and shows violations with «Всё равно записать»; contacts without consent checkbox. Notifications screen: salon feed, marks read on open.

- [ ] **Step 1: Failing tests** for `diaryLayout`: booking 10:00–11:00 with open 9:00 → top 72, height 72; four-hands booking yields blocks in two columns with roles; master without shift and without bookings omitted; `free` gaps computed inside shift.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat: admin diary, booking card, manual booking, notifications`.

### Task 12: Admin — timesheet, replacements, masters, settings

**Files:**
- Create: `web/src/admin/Timesheet.tsx`, `ShiftSheet.tsx`, `Replacements.tsx`, `Masters.tsx`, `Settings.tsx`, `shiftPresets.ts`
- Test: `web/src/admin/shiftPresets.test.ts`

**Interfaces:**
- Produces: `SHIFT_PRESETS = [{label: '9–21', startMin: 540, endMin: 1260}, {label: '9–15', 540, 900}, {label: '15–21', 900, 1260}]`; `presetLabel(shift: Shift|null): string` → «9–21» / «10:30–19:00» / «Выходной».

Timesheet: week switcher (‹ неделя 1–7 дек ›), list of 7 day cards, each with masters' shift pills; day with warnings shows «Столов не хватит: …». Tap pill → ShiftSheet (presets, custom start/end selects in 30-min steps within salon hours, «Выходной»). Save → if `affected.length` → sheet «У мастера N записей вне смены» with «Разобрать сейчас» → Replacements. Button «Скопировать на следующую неделю» (confirm if next week has shifts) → same affected handling. Replacements: grouped by date; each booking card with candidate masters as buttons «Перевести к Мастер 3» and «Отменить»; top control: select master + «Перевести всех к …» → toast «Переведено: 3, не удалось: 1». Masters: list with name edit, toggles «Мужская эпиляция», «Работает». Settings: steppers for tables and devices, salon hours, PIN change, «Подключить уведомления в Telegram» hint («Откройте бота и отправьте /admin»), «Сбросить демо-данные» (confirm).

- [ ] **Step 1: Failing test:** `presetLabel` for preset, custom, null.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Browser check (Review Focus 5):** `npm run build && npm start`; in Chrome at 375×812 open `/admin`: diary columns scroll horizontally inside container, `document.documentElement.scrollWidth === 375`; TabBar not overlapping content; repeat for `/book`. Fix and recheck. Commit `feat: admin timesheet, replacements, masters, settings`.

### Task 13: Deployment config, instructions, memo, final verification

**Files:**
- Create: `render.yaml`, `docs/deploy-ru.md`, `docs/memo-patimat.md`, `README.md`

**Interfaces:**
- Consumes: everything.

- `render.yaml`: web service, `runtime: node`, `plan: free`, build `npm ci --include=dev && npm run build`, start `npm start`, health check `/api/health`, env vars `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `PUBLIC_URL` (sync: false), `NODE_VERSION=24`.
- `docs/deploy-ru.md` (for the user, plain Russian, numbered steps with what to click and what to send back): create bot in @BotFather (`/newbot`, copy token); GitHub account + repo push (I do the push once access is given); Neon signup → project in EU region → copy connection string; Render signup with GitHub → New → Blueprint → fill env vars → deploy → copy URL into `PUBLIC_URL` → redeploy; cron-job.org → job every 10 min GET `<URL>/api/health`; check link on mobile internet without VPN; set bot menu (automatic on start); test: /start, record, /admin + PIN.
- `docs/memo-patimat.md`: short message text for Patimat about what a real launch needs (spec §9; Russian server providers Selectel / Яндекс Облако / VK Cloud / REG.RU, ≈300–600 ₽/мес; domain; bot is free; consent text and Roskomnadzor operator notice; real masters, schedule, zones; prices later).
- `README.md`: dev commands, env vars, architecture in 5 lines.

- [ ] **Step 1:** Write files.
- [ ] **Step 2:** Full verification: `npm test` all green; `npm run build`; `npm start` with empty env → open `/`, book as client; open `/admin` with PIN 1234 → booking visible in diary, bell shows new booking; cancel → client «Мои записи» shows red cancelled + notification; set a master day off with bookings → replacement flow; copy week; reset demo.
- [ ] **Step 3:** Commit `chore: render deploy config, deploy guide, memo`.
