// City of Fayetteville official calendar (CivicPlus RSS feed).
import { fetchWithTimeout, decodeEntities, stripHtml } from '../util.js';

const FEED = 'https://www.fayetteville-ar.gov/RSSFeed.aspx?ModID=58&CID=All-calendar.xml';

export const sourceName = 'City of Fayetteville';

// Frequently used city venues so meetings there can be geo-verified.
const KNOWN_COORDS = [
  { match: /113 w\.? mountain/i, lat: 36.0626, lng: -94.1621 }, // City Hall
];

const MONTHS = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6,
  august: 7, september: 8, october: 9, november: 10, december: 11,
};

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1].trim() : '';
}

// "July 3, 2026" -> "2026-07-03" (feed dates are already Fayetteville-local)
function parseDate(s) {
  const m = s.match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  if (!m) return null;
  const mon = MONTHS[m[1].toLowerCase()];
  if (mon === undefined) return null;
  return `${m[3]}-${String(mon + 1).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
}

// "03:45 PM" on a local date -> ISO string with the feed's CT offset implied.
// We only need wall-clock comparisons, so store date + parsed hours/minutes.
function parseTimeRange(s) {
  const m = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  const to24 = (h, min, ap) => {
    let hh = Number(h) % 12;
    if (/pm/i.test(ap)) hh += 12;
    return { h: hh, m: Number(min) };
  };
  return { start: to24(m[1], m[2], m[3]), end: to24(m[4], m[5], m[6]) };
}

function fmt12(t) {
  const ap = t.h >= 12 ? 'PM' : 'AM';
  const h = t.h % 12 === 0 ? 12 : t.h % 12;
  return `${h}:${String(t.m).padStart(2, '0')} ${ap}`;
}

export async function fetchEvents() {
  const res = await fetchWithTimeout(FEED);
  if (!res.ok) throw new Error(`City RSS ${res.status}`);
  const xml = await res.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  const events = [];
  for (const item of items) {
    const title = decodeEntities(tag(item, 'title'));
    const link = tag(item, 'link');
    const date = parseDate(tag(item, 'calendarEvent:EventDates'));
    if (!title || !date) continue;
    const range = parseTimeRange(tag(item, 'calendarEvent:EventTimes'));
    const allDay = !range || (range.start.h === 0 && range.end.h === 23 && range.end.m === 59);

    const descHtml = decodeEntities(tag(item, 'description'));
    const locMatch = descHtml.match(/Location:<\/strong>\s*(?:<br>)?([\s\S]*?)(?:<strong>Description:|$)/i);
    const address = locMatch
      ? stripHtml(locMatch[1].replace(/<br\s*\/?>/gi, ', ')).replace(/\s*,\s*,/g, ',').replace(/^,\s*/, '').replace(/,\s*$/, '')
      : '';
    const descMatch = descHtml.match(/Description:<\/strong>\s*(?:<br>)?([\s\S]*)$/i);
    const description = descMatch ? stripHtml(descMatch[1]) : '';

    const known = KNOWN_COORDS.find((k) => k.match.test(address));
    const eid = (link.match(/EID=(\d+)/) || [])[1] || title.replace(/\W+/g, '-');

    // Wall-clock ISO with CT offset unknown at parse time; use local components.
    const startIso = allDay
      ? `${date}T00:00:00`
      : `${date}T${String(range.start.h).padStart(2, '0')}:${String(range.start.m).padStart(2, '0')}:00`;
    const endIso = allDay || !range
      ? null
      : `${date}T${String(range.end.h).padStart(2, '0')}:${String(range.end.m).padStart(2, '0')}:00`;

    events.push({
      id: `cityfay-${eid}-${date}`,
      eventKey: `cityfay-${eid}`,
      source: sourceName,
      title,
      description: description ||
        'Official City of Fayetteville event. See the city calendar page for full details and agenda.',
      url: link,
      photoUrl: null,
      date,
      allDay,
      startTime: allDay ? null : fmt12(range.start),
      endTime: allDay ? null : fmt12(range.end),
      startIso,
      endIso,
      venue: '',
      address,
      lat: known?.lat ?? null,
      lng: known?.lng ?? null,
      types: ['City & Government'],
      cost: '',
      ticketUrl: '',
    });
  }
  return events;
}
