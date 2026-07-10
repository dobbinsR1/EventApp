import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dbPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data.sqlite');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );

  -- Snapshot of aggregated events so reviews keep context even after
  -- an event drops off the upstream feeds.
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    event_key TEXT NOT NULL,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    url TEXT,
    photo_url TEXT,
    date TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    start_time TEXT,
    end_time TEXT,
    start_iso TEXT,
    end_iso TEXT,
    venue TEXT,
    address TEXT,
    lat REAL,
    lng REAL,
    types TEXT,
    cost TEXT,
    ticket_url TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
  CREATE INDEX IF NOT EXISTS idx_events_key ON events(event_key);


  CREATE TABLE IF NOT EXISTS checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    event_key TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    method TEXT NOT NULL,           -- 'geo' (location+time verified) | 'time' (time window only)
    distance_m REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, instance_id)
  );

  CREATE TABLE IF NOT EXISTS saves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    instance_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, instance_id)
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    event_key TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, event_key)
  );
  CREATE INDEX IF NOT EXISTS idx_reviews_key ON reviews(event_key);
`);

// Migration: multi-city support (Fayetteville / Springdale / Rogers).
try {
  db.exec(`ALTER TABLE events ADD COLUMN city TEXT NOT NULL DEFAULT 'Fayetteville'`);
} catch { /* column already exists */ }

// Taste-quiz answers (optional at sign-up) powering the For You feed.
db.exec(`
  CREATE TABLE IF NOT EXISTS user_prefs (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    interests TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

export function upsertEvents(events) {
  const stmt = db.prepare(`
    INSERT INTO events (id, event_key, source, title, description, url, photo_url,
      date, all_day, start_time, end_time, start_iso, end_iso, venue, address,
      lat, lng, types, cost, ticket_url, city, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      title=excluded.title, description=excluded.description, url=excluded.url,
      photo_url=excluded.photo_url, date=excluded.date, all_day=excluded.all_day,
      start_time=excluded.start_time, end_time=excluded.end_time,
      start_iso=excluded.start_iso, end_iso=excluded.end_iso,
      venue=excluded.venue, address=excluded.address, lat=excluded.lat, lng=excluded.lng,
      types=excluded.types, cost=excluded.cost, ticket_url=excluded.ticket_url,
      city=excluded.city, updated_at=datetime('now')
  `);
  for (const e of events) {
    stmt.run(
      e.id, e.eventKey, e.source, e.title, e.description ?? '', e.url ?? '',
      e.photoUrl ?? null, e.date, e.allDay ? 1 : 0, e.startTime ?? null,
      e.endTime ?? null, e.startIso ?? null, e.endIso ?? null, e.venue ?? '',
      e.address ?? '', e.lat ?? null, e.lng ?? null,
      JSON.stringify(e.types ?? []), e.cost ?? '', e.ticketUrl ?? '',
      e.city ?? 'Fayetteville'
    );
  }
}

export function rowToEvent(r) {
  return {
    id: r.id,
    eventKey: r.event_key,
    source: r.source,
    title: r.title,
    description: r.description,
    url: r.url,
    photoUrl: r.photo_url,
    date: r.date,
    allDay: !!r.all_day,
    startTime: r.start_time,
    endTime: r.end_time,
    startIso: r.start_iso,
    endIso: r.end_iso,
    venue: r.venue,
    address: r.address,
    lat: r.lat,
    lng: r.lng,
    types: JSON.parse(r.types || '[]'),
    cost: r.cost,
    ticketUrl: r.ticket_url,
    city: r.city || 'Fayetteville',
  };
}
