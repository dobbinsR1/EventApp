import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, rowToEvent } from './lib/db.js';
import { startSyncLoop, status as syncStatus } from './lib/aggregator.js';
import { distanceMeters, localDateStr, CITIES } from './lib/util.js';
import { computeTags, TAB_DEFS } from './lib/tags.js';
import { INTEREST_KEYS, scoreEvent } from './lib/prefs.js';

const cityParam = (req) => (CITIES.includes(req.query.city) ? req.query.city : 'Fayetteville');

const app = express();
const PORT = process.env.PORT || 4180;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CHECKIN_RADIUS_M = 800;          // GPS slop allowance around the venue
const CHECKIN_OPEN_BEFORE_MS = 2 * 3600e3;   // can check in 2h before start
const CHECKIN_OPEN_AFTER_MS = 4 * 3600e3;    // ...until 4h after end (or 6h after start)

app.use(express.json());

// --- tiny cookie-session auth -----------------------------------------------

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function currentUser(req) {
  const token = parseCookies(req).session;
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > datetime('now')
  `).get(token);
  return row || null;
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))`)
    .run(token, userId);
  res.setHeader('Set-Cookie', `session=${token}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax`);
}

app.post('/api/auth/register', (req, res) => {
  const { email, name, password } = req.body || {};
  if (!email || !/.+@.+\..+/.test(email)) return res.status(400).json({ error: 'Valid email required.' });
  if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Display name required.' });
  if (!password || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const salt = crypto.randomBytes(16).toString('hex');
  try {
    const info = db.prepare(`INSERT INTO users (email, name, pass_hash, salt) VALUES (?, ?, ?, ?)`)
      .run(email.trim().toLowerCase(), name.trim(), hashPassword(password, salt), salt);
    startSession(res, Number(info.lastInsertRowid));
    res.json({ ok: true, user: { name: name.trim(), email: email.trim().toLowerCase() } });
  } catch {
    res.status(409).json({ error: 'An account with that email already exists.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare(`SELECT * FROM users WHERE email = ?`).get((email || '').trim().toLowerCase());
  if (!user || hashPassword(password || '', user.salt) !== user.pass_hash) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  startSession(res, user.id);
  res.json({ ok: true, user: { name: user.name, email: user.email } });
});

app.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req).session;
  if (token) db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
  res.setHeader('Set-Cookie', 'session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.json({ user: null });
  const prefs = db.prepare(`SELECT 1 FROM user_prefs WHERE user_id = ?`).get(user.id);
  res.json({ user: { name: user.name, email: user.email, hasPrefs: !!prefs } });
});

// --- taste quiz (optional, powers the For You feed) --------------------------

app.get('/api/prefs', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in first.' });
  const row = db.prepare(`SELECT interests FROM user_prefs WHERE user_id = ?`).get(user.id);
  res.json({ interests: row ? JSON.parse(row.interests) : null });
});

app.post('/api/prefs', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in first.' });
  const interests = (Array.isArray(req.body?.interests) ? req.body.interests : [])
    .filter((k) => INTEREST_KEYS.includes(k));
  if (!interests.length) {
    db.prepare(`DELETE FROM user_prefs WHERE user_id = ?`).run(user.id);
    return res.json({ ok: true, interests: null });
  }
  db.prepare(`
    INSERT INTO user_prefs (user_id, interests, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET interests=excluded.interests, updated_at=datetime('now')
  `).run(user.id, JSON.stringify(interests));
  res.json({ ok: true, interests });
});

// --- events ------------------------------------------------------------------

function reviewSummaries(eventKeys) {
  if (!eventKeys.length) return {};
  const placeholders = eventKeys.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT event_key, COUNT(*) AS count, AVG(rating) AS avg
    FROM reviews WHERE event_key IN (${placeholders}) GROUP BY event_key
  `).all(...eventKeys);
  const out = {};
  for (const r of rows) out[r.event_key] = { count: r.count, avg: Math.round(r.avg * 10) / 10 };
  return out;
}

app.get('/api/events', (req, res) => {
  const date = String(req.query.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date=YYYY-MM-DD required' });
  const rows = db.prepare(`
    SELECT * FROM events WHERE date = ? AND city = ?
    ORDER BY all_day DESC, start_iso ASC, title ASC
  `).all(date, cityParam(req));
  const events = rows.map(rowToEvent);
  const summaries = reviewSummaries([...new Set(events.map((e) => e.eventKey))]);
  for (const e of events) {
    e.reviews = summaries[e.eventKey] || { count: 0, avg: null };
    e.tags = computeTags(e);
  }
  const user = currentUser(req);
  const mySaves = user
    ? db.prepare(`SELECT instance_id FROM saves WHERE user_id = ?`).all(user.id).map((r) => r.instance_id)
    : [];
  res.json({ date, events, mySaves });
});

// Home-page feed: upcoming events, optionally filtered to a browse tab.
app.get('/api/upcoming', (req, res) => {
  const tag = String(req.query.tag || '');
  const def = TAB_DEFS.find((d) => d.tag === tag);
  const days = Math.min(Number(req.query.days) || def?.horizonDays || (tag === 'foryou' ? 30 : 14), 366);
  const today = localDateStr();
  const until = localDateStr(new Date(Date.now() + days * 86400e3));
  const rows = db.prepare(`
    SELECT * FROM events WHERE date >= ? AND date <= ? AND city = ?
    ORDER BY date ASC, all_day DESC, start_iso ASC, title ASC
  `).all(today, until, cityParam(req));
  let events = rows.map(rowToEvent);
  for (const e of events) e.tags = computeTags(e);
  if (def) events = events.filter((e) => e.tags.includes(tag));
  if (tag === 'foryou') {
    const user = currentUser(req);
    const row = user && db.prepare(`SELECT interests FROM user_prefs WHERE user_id = ?`).get(user.id);
    if (!row) {
      return res.json({ events: [], needsPrefs: true, mySaves: [], tabs: TAB_DEFS.map(({ tag: t, label }) => ({ tag: t, label })) });
    }
    const interests = JSON.parse(row.interests);
    events = events
      .map((e) => ({ e, score: scoreEvent(e, interests) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => a.e.date.localeCompare(b.e.date) || b.score - a.score)
      .map((x) => x.e);
  }
  const limit = Math.min(Number(req.query.limit) || 80, 500);
  events = events.slice(0, limit);
  const summaries = reviewSummaries([...new Set(events.map((e) => e.eventKey))]);
  for (const e of events) e.reviews = summaries[e.eventKey] || { count: 0, avg: null };
  const user = currentUser(req);
  const mySaves = user
    ? db.prepare(`SELECT instance_id FROM saves WHERE user_id = ?`).all(user.id).map((r) => r.instance_id)
    : [];
  res.json({ events, mySaves, tabs: TAB_DEFS.map(({ tag: t, label }) => ({ tag: t, label })) });
});

app.get('/api/days', (req, res) => {
  const month = String(req.query.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'month=YYYY-MM required' });
  const rows = db.prepare(`
    SELECT date, COUNT(*) AS count FROM events WHERE date LIKE ? AND city = ? GROUP BY date
  `).all(`${month}-%`, cityParam(req));
  const days = {};
  for (const r of rows) days[r.date] = r.count;
  res.json({ month, days });
});

app.get('/api/event/:id', (req, res) => {
  const row = db.prepare(`SELECT * FROM events WHERE id = ?`).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Event not found.' });
  const event = rowToEvent(row);
  const reviews = db.prepare(`
    SELECT r.rating, r.body, r.created_at, u.name AS author,
      (SELECT method FROM checkins c WHERE c.user_id = r.user_id AND c.event_key = r.event_key
        ORDER BY c.created_at LIMIT 1) AS checkin_method
    FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.event_key = ? ORDER BY r.created_at DESC
  `).all(event.eventKey);
  const user = currentUser(req);
  let mine = { checkedIn: false, reviewed: false, saved: false };
  if (user) {
    mine.checkedIn = !!db.prepare(`SELECT 1 FROM checkins WHERE user_id = ? AND event_key = ?`)
      .get(user.id, event.eventKey);
    mine.reviewed = !!db.prepare(`SELECT 1 FROM reviews WHERE user_id = ? AND event_key = ?`)
      .get(user.id, event.eventKey);
    mine.saved = !!db.prepare(`SELECT 1 FROM saves WHERE user_id = ? AND instance_id = ?`)
      .get(user.id, event.id);
  }
  const summary = reviewSummaries([event.eventKey])[event.eventKey] || { count: 0, avg: null };
  res.json({ event, reviews, summary, mine, signedIn: !!user });
});

// --- saved events ("My List") ---------------------------------------------------

app.get('/api/saves', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to see your list.' });
  const rows = db.prepare(`
    SELECT e.* FROM saves s JOIN events e ON e.id = s.instance_id
    WHERE s.user_id = ? ORDER BY e.date ASC, e.start_iso ASC
  `).all(user.id);
  const events = rows.map(rowToEvent);
  const summaries = reviewSummaries([...new Set(events.map((e) => e.eventKey))]);
  for (const e of events) {
    e.reviews = summaries[e.eventKey] || { count: 0, avg: null };
    e.tags = computeTags(e);
  }
  res.json({ events });
});

app.post('/api/saves', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to save events to your list.' });
  const instanceId = String(req.body?.instanceId || '');
  if (!db.prepare(`SELECT 1 FROM events WHERE id = ?`).get(instanceId)) {
    return res.status(404).json({ error: 'Event not found.' });
  }
  const existing = db.prepare(`SELECT id FROM saves WHERE user_id = ? AND instance_id = ?`)
    .get(user.id, instanceId);
  if (existing) {
    db.prepare(`DELETE FROM saves WHERE id = ?`).run(existing.id);
    return res.json({ saved: false });
  }
  db.prepare(`INSERT INTO saves (user_id, instance_id) VALUES (?, ?)`).run(user.id, instanceId);
  res.json({ saved: true });
});

// --- check-in (proof of attendance) -------------------------------------------

function checkinWindow(event) {
  const start = event.startIso ? new Date(event.startIso).getTime() : null;
  if (event.allDay || start === null || Number.isNaN(start)) {
    // All-day: the whole local day plus the after-grace.
    const dayStart = new Date(`${event.date}T00:00:00`).getTime();
    return { open: dayStart, close: dayStart + 24 * 3600e3 + CHECKIN_OPEN_AFTER_MS };
  }
  const end = event.endIso ? new Date(event.endIso).getTime() : null;
  const close = (end && !Number.isNaN(end) ? end : start + 2 * 3600e3) + CHECKIN_OPEN_AFTER_MS;
  return { open: start - CHECKIN_OPEN_BEFORE_MS, close };
}

app.post('/api/checkin', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to check in.' });
  const { instanceId, lat, lng } = req.body || {};
  const row = db.prepare(`SELECT * FROM events WHERE id = ?`).get(String(instanceId || ''));
  if (!row) return res.status(404).json({ error: 'Event not found.' });
  const event = rowToEvent(row);

  const now = Date.now();
  const { open, close } = checkinWindow(event);
  if (now < open) return res.status(400).json({ error: 'Check-in opens closer to the event start time.' });
  if (now > close) return res.status(400).json({ error: 'The check-in window for this event has closed.' });

  let method = 'time';
  let distance = null;
  if (event.lat != null && event.lng != null) {
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({ error: 'This event verifies attendance by location. Please allow location access and try again.' });
    }
    distance = distanceMeters(lat, lng, event.lat, event.lng);
    if (distance > CHECKIN_RADIUS_M) {
      return res.status(400).json({ error: `You appear to be ${(distance / 1000).toFixed(1)} km from the venue. Check in from the event to verify attendance.` });
    }
    method = 'geo';
  }

  db.prepare(`
    INSERT INTO checkins (user_id, event_key, instance_id, method, distance_m)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, instance_id) DO UPDATE SET method=excluded.method, distance_m=excluded.distance_m
  `).run(user.id, event.eventKey, event.id, method, distance);
  res.json({ ok: true, method });
});

// --- reviews -------------------------------------------------------------------

app.post('/api/reviews', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to leave a review.' });
  const { eventKey, rating, body } = req.body || {};
  const r = Number(rating);
  if (!eventKey || !Number.isInteger(r) || r < 1 || r > 5) {
    return res.status(400).json({ error: 'A star rating from 1 to 5 is required.' });
  }
  const attended = db.prepare(`SELECT 1 FROM checkins WHERE user_id = ? AND event_key = ?`)
    .get(user.id, String(eventKey));
  if (!attended) {
    return res.status(403).json({ error: 'Only verified attendees can review. Check in at the event first.' });
  }
  const text = String(body || '').trim().slice(0, 2000);
  db.prepare(`
    INSERT INTO reviews (user_id, event_key, rating, body) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, event_key) DO UPDATE SET rating=excluded.rating, body=excluded.body,
      created_at=datetime('now')
  `).run(user.id, String(eventKey), r, text);
  res.json({ ok: true });
});

// --- add-to-calendar (.ics) ------------------------------------------------------

app.get('/api/event/:id/ics', (req, res) => {
  const row = db.prepare(`SELECT * FROM events WHERE id = ?`).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Event not found.' });
  const e = rowToEvent(row);
  const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const stamp = (iso, fallbackDate) => {
    if (!iso) return `${fallbackDate.replace(/-/g, '')}`;
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    return m ? `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}00` : fallbackDate.replace(/-/g, '');
  };
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fayetteville Events//EN',
    'BEGIN:VEVENT',
    `UID:${e.id}@fayetteville-events`,
    e.allDay
      ? `DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`
      : `DTSTART;TZID=America/Chicago:${stamp(e.startIso, e.date)}`,
    ...(e.endIso && !e.allDay ? [`DTEND;TZID=America/Chicago:${stamp(e.endIso, e.date)}`] : []),
    `SUMMARY:${icsEsc(e.title)}`,
    `LOCATION:${icsEsc([e.venue, e.address].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${icsEsc(`${(e.description || '').slice(0, 400)}\n\n${e.url}`)}`,
    ...(e.url ? [`URL:${e.url}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${e.id}.ics"`);
  res.send(lines.join('\r\n'));
});

// --- misc ----------------------------------------------------------------------

app.get('/api/status', (_req, res) => res.json(syncStatus));

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

startSyncLoop();
app.listen(PORT, () => console.log(`Fayetteville Events running at http://localhost:${PORT}`));
