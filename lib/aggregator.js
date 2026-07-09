import * as uark from './sources/uark.js';
import { makeCivicCalendar } from './sources/civicplus.js';
import * as eventbrite from './sources/eventbrite.js';
import * as meetup from './sources/meetup.js';
import * as razorbacks from './sources/razorbacks.js';
import { db, upsertEvents } from './db.js';
import { localDateStr } from './util.js';

const cityFayetteville = makeCivicCalendar({
  feed: 'https://www.fayetteville-ar.gov/RSSFeed.aspx?ModID=58&CID=All-calendar.xml',
  name: 'City of Fayetteville',
  city: 'Fayetteville',
  idPrefix: 'cityfay',
  knownCoords: [{ match: /113 w\.? mountain/i, lat: 36.0626, lng: -94.1621 }], // City Hall
});
const cityRogers = makeCivicCalendar({
  feed: 'https://www.rogersar.gov/RSSFeed.aspx?ModID=58&CID=All-calendar.xml',
  name: 'City of Rogers',
  city: 'Rogers',
  idPrefix: 'cityrog',
  knownCoords: [{ match: /301 w\.? chestnut/i, lat: 36.3320, lng: -94.1185 }], // Rogers City Hall
});

// Order matters: earlier sources win when the same event appears in several.
const SOURCES = [razorbacks, uark, cityFayetteville, cityRogers, eventbrite, meetup];
const SYNC_INTERVAL_MS = 30 * 60 * 1000;

export const status = { lastSync: null, sourceResults: {} };

export async function syncAll() {
  const all = [];
  const succeeded = [];
  for (const src of SOURCES) {
    try {
      const events = await src.fetchEvents();
      all.push(...events);
      succeeded.push(src.sourceName);
      status.sourceResults[src.sourceName] = { ok: true, count: events.length, at: new Date().toISOString() };
    } catch (err) {
      // A failing source shouldn't take the app down; keep its cached events.
      status.sourceResults[src.sourceName] = { ok: false, error: String(err.message || err), at: new Date().toISOString() };
      console.error(`[sync] ${src.sourceName} failed:`, err.message || err);
    }
  }

  // The same event can be listed by multiple sources (e.g. a library program
  // on both the city feed and Eventbrite). Keep the first source's copy.
  const seen = new Set();
  const deduped = all.filter((e) => {
    const key = `${e.city}|${e.date}|${e.title.toLowerCase().replace(/\W+/g, ' ').trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (deduped.length) {
    upsertEvents(deduped);
    // Drop upcoming events a healthy source no longer lists (cancellations,
    // reschedules). Past events are kept so reviews retain their context.
    const today = localDateStr();
    for (const name of succeeded) {
      const keep = new Set(deduped.filter((e) => e.source === name).map((e) => e.id));
      const rows = db.prepare(`SELECT id FROM events WHERE source = ? AND date >= ?`).all(name, today);
      const del = db.prepare(`DELETE FROM events WHERE id = ?`);
      for (const r of rows) if (!keep.has(r.id)) del.run(r.id);
    }
  }
  status.lastSync = new Date().toISOString();
  console.log(`[sync] stored ${all.length} event instances`,
    Object.entries(status.sourceResults).map(([k, v]) => `${k}: ${v.ok ? v.count : 'FAILED'}`).join(' | '));
}

export function startSyncLoop() {
  syncAll();
  setInterval(syncAll, SYNC_INTERVAL_MS).unref();
}
