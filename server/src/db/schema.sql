CREATE TABLE IF NOT EXISTS masters (
  id serial PRIMARY KEY,
  name text NOT NULL,
  does_male boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS shifts (
  master_id integer NOT NULL REFERENCES masters(id) ON DELETE CASCADE,
  date text NOT NULL,
  start_min integer NOT NULL,
  end_min integer NOT NULL,
  PRIMARY KEY (master_id, date)
);

CREATE TABLE IF NOT EXISTS bookings (
  id serial PRIMARY KEY,
  master_id integer NOT NULL REFERENCES masters(id),
  second_master_id integer REFERENCES masters(id),
  date text NOT NULL,
  start_min integer NOT NULL,
  duration_min integer NOT NULL,
  zones jsonb NOT NULL DEFAULT '[]',
  client_name text NOT NULL,
  client_phone text NOT NULL,
  telegram_id text,
  source text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  forced boolean NOT NULL DEFAULT false,
  admin_comment text,
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bookings_date_idx ON bookings(date);
CREATE INDEX IF NOT EXISTS bookings_phone_idx ON bookings(client_phone);

CREATE TABLE IF NOT EXISTS settings (
  id integer PRIMARY KEY CHECK (id = 1),
  tables integer NOT NULL,
  devices integer NOT NULL,
  open_min integer NOT NULL,
  close_min integer NOT NULL,
  admin_pin text NOT NULL,
  admin_chat_id text
);

CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY,
  recipient text NOT NULL CHECK (recipient IN ('client', 'salon')),
  booking_id integer,
  client_phone text,
  kind text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
