// Meetup public "find events" pages for Fayetteville. This is where small
// local groups live — hiking clubs, board-game nights, writing circles, and
// park events like the Gulley Park concert series that bigger calendars miss.
// Data comes from the Apollo state embedded in the public pages (no login).
import { fetchWithTimeout, localDateStr, localTimeStr, normalizeCity } from '../util.js';

export const sourceName = 'Meetup';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
// Extra keyword sweeps widen coverage beyond the default recommendations.
const CITY_SWEEPS = [
  { city: 'Fayetteville', keywords: ['', 'outdoors', 'games', 'music', 'art'] },
  { city: 'Springdale', keywords: [''] },
  { city: 'Rogers', keywords: ['', 'outdoors'] },
];
const findUrl = (city, kw) =>
  `https://www.meetup.com/find/?location=us--ar--${city}&source=EVENTS${kw ? `&keywords=${kw}` : ''}`;

const MAX_DETAIL_FETCHES_PER_SYNC = 60;

const SUBTYPE_LABELS = {
  MusicEvent: 'Live Music', ComedyEvent: 'Comedy', FoodEvent: 'Food & Drink',
  EducationEvent: 'Classes & Workshops', BusinessEvent: 'Business',
  SportsEvent: 'Sports & Fitness', TheaterEvent: 'Arts & Culture',
  DanceEvent: 'Arts & Culture', VisualArtsEvent: 'Arts & Culture',
  LiteraryEvent: 'Arts & Culture', ChildrensEvent: 'Family & Education',
  SocialEvent: 'Groups & Meetups',
};

// Meetup's schema.org subtype reflects the *group's* category, not the event
// (a foodie group's concert comes back FoodEvent), so the title gets first say.
const TITLE_TYPES = [
  [/concert|live music|open mic|karaoke|\bband\b|\bdj\b/i, 'Live Music'],
  [/firework|festival|parade|celebration/i, 'Festivals'],
  [/board game|game night|tabletop|\bd&d\b|dungeons|trivia|chess|poker/i, 'Games & Trivia'],
  [/hik(e|ing)|trail|\brun\b|\bride\b|cycling|\bbike\b|climb|yoga|fitness|pickleball|paddle/i, 'Outdoors & Fitness'],
  [/writ(e|ing)|book club|poetry|author|paint|craft|photograph/i, 'Arts & Culture'],
  [/dinner|brunch|lunch|coffee|beer|wine|potluck|cook/i, 'Food & Drink'],
];

function classify(title, subtypeLabel) {
  for (const [re, label] of TITLE_TYPES) if (re.test(title)) return label;
  return subtypeLabel ?? 'Groups & Meetups';
}

// eventUrl -> { endIso, typeLabel, venue, address, lat, lng } | null
const detailCache = new Map();

async function fetchPage(url) {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.text();
}

function apolloState(html) {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1])?.props?.pageProps?.__APOLLO_STATE__ ?? null; }
  catch { return null; }
}

function photoUrlFrom(apollo, ref) {
  const p = ref?.__ref ? apollo[ref.__ref] : null;
  return p?.highResUrl || (p?.baseUrl && p?.id ? `${p.baseUrl}${p.id}/676x676.jpg` : null);
}

async function fetchDetail(url) {
  if (detailCache.has(url)) return detailCache.get(url);
  let detail = null;
  try {
    const html = await fetchPage(url);
    detail = {};
    const apollo = apolloState(html);
    if (apollo) {
      const venue = Object.entries(apollo).find(([k]) => k.startsWith('Venue:'))?.[1];
      if (venue) {
        detail.venue = venue.name || '';
        detail.address = [venue.address, venue.city, venue.state].filter(Boolean).join(', ');
        detail.lat = venue.lat ?? venue.latitude ?? null;
        detail.lng = venue.lng ?? venue.longitude ?? null;
      }
    }
    const ldRe = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
    let m;
    while ((m = ldRe.exec(html))) {
      try {
        const d = JSON.parse(m[1]);
        if (typeof d['@type'] === 'string' && /Event/.test(d['@type'])) {
          detail.endIso = d.endDate && /T/.test(d.endDate) ? d.endDate : null;
          detail.typeLabel = SUBTYPE_LABELS[d['@type']] ?? null;
        }
      } catch { /* skip malformed block */ }
    }
  } catch { detail = null; }
  detailCache.set(url, detail);
  return detail;
}

export async function fetchEvents() {
  const found = new Map(); // event id -> { ev, apollo, pageCity }
  for (const { city, keywords } of CITY_SWEEPS) {
    for (const kw of keywords) {
      let apollo;
      try {
        apollo = apolloState(await fetchPage(findUrl(city, kw)));
      } catch { continue; } // one bad sweep shouldn't sink the source
      if (!apollo) continue;
      for (const [key, ev] of Object.entries(apollo)) {
        if (!key.startsWith('Event:')) continue;
        if (!ev?.title || !ev?.dateTime || !ev?.eventUrl) continue;
        if (ev.eventType && ev.eventType !== 'PHYSICAL') continue; // skip online-only
        if (!found.has(ev.id)) found.set(ev.id, { ev, apollo, pageCity: city });
      }
    }
  }

  // Enrich venue/address/end-time from event pages (cached across syncs).
  const entries = [...found.values()];
  const queue = entries.filter((e) => !detailCache.has(e.ev.eventUrl)).slice(0, MAX_DETAIL_FETCHES_PER_SYNC);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let e = queue.shift(); e; e = queue.shift()) await fetchDetail(e.ev.eventUrl);
  }));

  const events = [];
  for (const { ev, apollo, pageCity } of entries) {
    const start = new Date(ev.dateTime);
    if (Number.isNaN(start.getTime())) continue;
    const detail = detailCache.get(ev.eventUrl) || {};
    const city = normalizeCity(detail.address, pageCity);
    const groupRef = ev.group?.__ref ? apollo[ev.group.__ref] : null;
    const groupName = groupRef?.name || ev.group?.urlname || '';
    const date = localDateStr(start);
    const end = detail.endIso ? new Date(detail.endIso) : null;

    events.push({
      id: `meetup-${ev.id}-${date}`,
      eventKey: `meetup-${ev.id}`,
      source: 'Meetup',
      title: ev.title,
      description: (ev.description || '').trim() +
        (groupName ? `\n\nHosted by the "${groupName}" group on Meetup.` : ''),
      url: ev.eventUrl,
      photoUrl: photoUrlFrom(apollo, ev.featuredEventPhoto || ev.displayPhoto),
      date,
      allDay: false,
      startTime: localTimeStr(start),
      endTime: end && !Number.isNaN(end.getTime()) ? localTimeStr(end) : null,
      startIso: ev.dateTime,
      endIso: detail.endIso ?? null,
      venue: detail.venue || '',
      address: detail.address || '',
      lat: detail.lat ?? null,
      lng: detail.lng ?? null,
      types: [classify(ev.title, detail.typeLabel)],
      city,
      cost: ev.feeSettings ? '' : 'Free to attend (RSVP on Meetup)',
      ticketUrl: '',
    });
  }
  return events;
}
