// Eventbrite public NWA listings (schema.org JSON-LD embedded in the city
// and category pages). Covers community events, live music, library
// programs, markets, classes, and more across Fayetteville, Springdale,
// and Rogers.
import { fetchWithTimeout, localDateStr, localTimeStr, normalizeCity } from '../util.js';

export const sourceName = 'Eventbrite';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const BASE = 'https://www.eventbrite.com/d';

// Category listing pages double as our event-type tagger.
const CITY_SETS = [
  { city: 'Fayetteville', slug: 'ar--fayetteville', pages: [
    { path: 'events', pages: 3, type: null },
    { path: 'music--events', pages: 1, type: 'Live Music' },
    { path: 'food-and-drink--events', pages: 1, type: 'Food & Drink' },
    { path: 'arts--events', pages: 1, type: 'Arts & Culture' },
    { path: 'family-and-education--events', pages: 1, type: 'Family & Education' },
    { path: 'nightlife--events', pages: 1, type: 'Nightlife' },
  ] },
  { city: 'Springdale', slug: 'ar--springdale', pages: [
    { path: 'events', pages: 2, type: null },
    { path: 'music--events', pages: 1, type: 'Live Music' },
    { path: 'family-and-education--events', pages: 1, type: 'Family & Education' },
  ] },
  { city: 'Rogers', slug: 'ar--rogers', pages: [
    { path: 'events', pages: 2, type: null },
    { path: 'music--events', pages: 1, type: 'Live Music' },
    { path: 'nightlife--events', pages: 1, type: 'Nightlife' },
  ] },
];

const MAX_DETAIL_FETCHES_PER_SYNC = 120;
const MULTIDAY_EXPAND_LIMIT = 3;

// url -> { startIso, endIso } from event detail pages (exact times); persists
// for the life of the process so re-syncs stay cheap.
const detailCache = new Map();

function extractLdJson(html) {
  const out = [];
  const re = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    try { out.push(JSON.parse(m[1])); } catch { /* skip malformed block */ }
  }
  return out;
}

async function fetchPage(url) {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.text();
}

async function fetchListing(slug, path, page) {
  const url = `${BASE}/${slug}/${path}/${page > 1 ? `?page=${page}` : ''}`;
  const blocks = extractLdJson(await fetchPage(url));
  const list = blocks.find((b) => b['@type'] === 'ItemList');
  return (list?.itemListElement ?? []).map((li) => li.item).filter((it) => it?.['@type'] === 'Event');
}

// schema.org Event subtype -> our display category (used when the event
// didn't appear on any category listing page).
const SUBTYPE_LABELS = {
  MusicEvent: 'Live Music', ComedyEvent: 'Comedy', FoodEvent: 'Food & Drink',
  EducationEvent: 'Classes & Workshops', BusinessEvent: 'Business',
  SportsEvent: 'Sports & Fitness', TheaterEvent: 'Arts & Culture',
  DanceEvent: 'Arts & Culture', VisualArtsEvent: 'Arts & Culture',
  ChildrensEvent: 'Family & Education', Festival: 'Festivals', SocialEvent: 'Community',
};

async function fetchDetailTimes(url) {
  if (detailCache.has(url)) return detailCache.get(url);
  let detail = null;
  try {
    const html = await fetchPage(url);
    const blocks = extractLdJson(html);
    const ev = blocks.find((b) => typeof b['@type'] === 'string'
      && /Event|Festival/.test(b['@type']) && b.startDate);
    if (ev && /T\d{2}:\d{2}/.test(ev.startDate)) {
      const offer = Array.isArray(ev.offers) ? ev.offers[0] : ev.offers;
      const low = Number(offer?.lowPrice);
      const high = Number(offer?.highPrice);
      const fmt = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
      let cost = null;
      if (!Number.isNaN(low)) {
        cost = low === 0 && (!high || high === 0) ? 'Free'
          : (Number.isNaN(high) || high === low) ? fmt(low) : `${fmt(low)}–${fmt(high)}`;
      }
      detail = {
        startIso: ev.startDate,
        endIso: ev.endDate && /T/.test(ev.endDate) ? ev.endDate : null,
        typeLabel: SUBTYPE_LABELS[ev['@type']] ?? null,
        cost,
      };
    } else {
      // Fallback: Eventbrite embeds local wall-clock times in page data.
      const s = html.match(/"startDate":\{"timezone":"[^"]+","local":"([^"]+)"/);
      const e = html.match(/"endDate":\{"timezone":"[^"]+","local":"([^"]+)"/);
      if (s) detail = { startIso: s[1], endIso: e ? e[1] : null, typeLabel: null };
    }
  } catch { /* keep date-only fallback */ }
  detailCache.set(url, detail);
  return detail;
}

function shiftDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export async function fetchEvents() {
  // Gather listings; the plain pages give coverage, category pages give types.
  const byUrl = new Map();
  for (const { city, slug, pages: cityPages } of CITY_SETS) {
    for (const { path, pages, type } of cityPages) {
      for (let p = 1; p <= pages; p++) {
        let items;
        try { items = await fetchListing(slug, path, p); }
        catch { break; } // a missing category page shouldn't sink the source
        for (const it of items) {
          if (!it.url || !it.startDate) continue;
          const entry = byUrl.get(it.url) ?? { item: it, types: new Set(), pageCity: city };
          if (type) entry.types.add(type);
          byUrl.set(it.url, entry);
        }
        if (items.length < 10) break; // last page
      }
    }
  }

  // Enrich date-only listings with exact times from their event pages.
  const entries = [...byUrl.values()];
  const needTimes = entries.filter((e) => !detailCache.has(e.item.url)).slice(0, MAX_DETAIL_FETCHES_PER_SYNC);
  const queue = [...needTimes];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let e = queue.shift(); e; e = queue.shift()) await fetchDetailTimes(e.item.url);
  }));

  const events = [];
  for (const { item: it, types, pageCity } of entries) {
    const times = detailCache.get(it.url) ?? null;
    const loc = it.location ?? {};
    const addr = loc.address ?? {};
    const geo = loc.geo ?? {};
    const city = normalizeCity(addr.addressLocality, pageCity);
    const address = [addr.streetAddress, addr.addressLocality, addr.addressRegion, addr.postalCode]
      .filter(Boolean).join(', ');
    const idBase = (it.url.match(/tickets-(\d+)/) || [])[1] || it.url.replace(/\W+/g, '').slice(-24);

    const startDate = String(it.startDate).slice(0, 10);
    const endDate = String(it.endDate ?? it.startDate).slice(0, 10);
    // Multi-day listings appear on each day, capped so months-long runs
    // don't flood every single day page.
    const dates = [startDate];
    for (let i = 1; i < MULTIDAY_EXPAND_LIMIT && shiftDateStr(startDate, i) <= endDate; i++) {
      dates.push(shiftDateStr(startDate, i));
    }

    for (const date of dates) {
      let startTime = null;
      let endTime = null;
      let startIso = `${date}T00:00:00`;
      let endIso = null;
      if (times && date === localDateStr(new Date(times.startIso))) {
        startIso = times.startIso;
        endIso = times.endIso;
        startTime = localTimeStr(new Date(times.startIso));
        endTime = times.endIso ? localTimeStr(new Date(times.endIso)) : null;
      }
      events.push({
        id: `eb-${idBase}-${date}`,
        eventKey: `eb-${idBase}`,
        source: sourceName,
        title: it.name || 'Untitled event',
        description: (it.description || '').trim(),
        url: it.url,
        photoUrl: it.image || null,
        date,
        allDay: !startTime,
        startTime,
        endTime,
        startIso,
        endIso,
        venue: loc.name || '',
        address,
        lat: geo.latitude ? Number(geo.latitude) : null,
        lng: geo.longitude ? Number(geo.longitude) : null,
        types: types.size ? [...types] : [times?.typeLabel ?? 'Community'],
        city,
        cost: times?.cost ?? '',
        ticketUrl: it.url,
      });
    }
  }
  return events;
}
