// Arkansas Razorbacks athletics — parsed from the official per-sport schedule
// pages on ArkansasRazorbacks.com. Only events played in Fayetteville are
// included (home games and hometown meets).
import { fetchWithTimeout } from '../util.js';

export const sourceName = 'Arkansas Razorbacks';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const LOGO = 'https://arkansasrazorbacks.com/wp-content/uploads/2021/10/Arkansas-Logo.png';

const SPORTS = [
  { path: 'm-footbl', sport: 'Football', venue: 'Donald W. Reynolds Razorback Stadium', lat: 36.0679, lng: -94.1790 },
  { path: 'm-baskbl', sport: "Men's Basketball", venue: 'Bud Walton Arena', lat: 36.0546, lng: -94.1791 },
  { path: 'w-baskbl', sport: "Women's Basketball", venue: 'Bud Walton Arena', lat: 36.0546, lng: -94.1791 },
  { path: 'm-basebl', sport: 'Baseball', venue: 'Baum-Walker Stadium', lat: 36.0492, lng: -94.1800 },
  { path: 'w-softbl', sport: 'Softball', venue: 'Bogle Park', lat: 36.0570, lng: -94.1860 },
  { path: 'w-soccer', sport: 'Soccer', venue: 'Razorback Field', lat: 36.0595, lng: -94.1850 },
  { path: 'w-volley', sport: 'Volleyball', venue: 'Barnhill Arena', lat: 36.0655, lng: -94.1777 },
  { path: 'w-gym', sport: 'Gymnastics', venue: 'Barnhill Arena', lat: 36.0655, lng: -94.1777 },
  { path: 'm-track', sport: 'Track & Field', venue: 'John McDonnell Field', lat: 36.0663, lng: -94.1815 },
  { path: 'w-track', sport: 'Track & Field', venue: 'John McDonnell Field', lat: 36.0663, lng: -94.1815 },
];

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function strip(s) {
  return (s || '').replace(/<[^>]*>/g, ' ').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim();
}

// "2026-27" + Sep -> 2026, + Feb -> 2027; plain "2026" -> 2026
function yearFor(season, month) {
  const m = season.match(/^(\d{4})(?:-(\d{2}))?$/);
  if (!m) return null;
  const first = Number(m[1]);
  if (!m[2]) return first;
  return month >= 8 ? first : first + 1;
}

function parseSchedule(html, cfg) {
  const seasonMatch = html.match(/<option[^>]*selected[^>]*>\s*([\d-]+)\s*<\/option>/);
  const season = seasonMatch ? seasonMatch[1] : String(new Date().getFullYear());

  const events = [];
  // Each game is a "blocks" container holding type/date/time/place/opponent.
  const blocks = html.split(/class="blocks"/).slice(1);
  for (const block of blocks) {
    const seg = block.slice(0, 6000);
    const place = strip((seg.match(/class="place"[^>]*>([\s\S]*?)<\/div>/) || [])[1]);
    if (!/fayetteville/i.test(place)) continue;

    const dateStr = strip((seg.match(/class="month"[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    const dm = dateStr.match(/([A-Za-z]{3})[a-z.]*\s+(\d{1,2})/i)
      || dateStr.match(/([A-Za-z]{3})[a-z.]*\.?\s*<?strong?>?\s*(\d{1,2})/i);
    // dateStr looks like "Sat. Sep. 5" — last month token + day number
    const tokens = dateStr.match(/([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2})/g);
    let month = null; let day = null;
    if (tokens) {
      for (const t of tokens) {
        const tm = t.match(/([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2})/);
        if (tm && MONTHS[tm[1].toLowerCase()]) { month = MONTHS[tm[1].toLowerCase()]; day = Number(tm[2]); }
      }
    }
    if (!month || !day) continue;
    const year = yearFor(season, month);
    if (!year) continue;
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    const timeStr = strip((seg.match(/class="time"[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    const tm2 = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    let startTime = null; let startIso = `${date}T00:00:00`;
    if (tm2) {
      let h = Number(tm2[1]) % 12;
      if (/pm/i.test(tm2[3])) h += 12;
      startTime = `${Number(tm2[1])}:${tm2[2]} ${tm2[3].toUpperCase()}`;
      startIso = `${date}T${String(h).padStart(2, '0')}:${tm2[2]}:00`;
    }

    const opponent = strip((seg.match(/class="opponent"[^>]*>([\s\S]*?)<\/div>/) || [])[1]) || 'TBA';
    const ticketMatch = seg.match(/href="([^"]*ticket[^"]*)"/i);

    const slug = `${cfg.path}-${date}-${opponent.toLowerCase().replace(/\W+/g, '-').slice(0, 30)}`;
    const isMeet = /invitational|relays|classic|championship|meet|open/i.test(opponent);
    events.push({
      id: `razorbacks-${slug}`,
      eventKey: `razorbacks-${slug}`,
      source: sourceName,
      title: isMeet
        ? `Razorback ${cfg.sport}: ${opponent}`
        : `Razorback ${cfg.sport} vs ${opponent}`,
      description: `Arkansas Razorbacks ${cfg.sport} — ${isMeet ? opponent : `Arkansas vs ${opponent}`} at ${cfg.venue}, Fayetteville. ` +
        `Schedule from ArkansasRazorbacks.com — check the official site for tickets, broadcast info, and any changes. Woo Pig!`,
      url: `https://arkansasrazorbacks.com/sport/${cfg.path}/schedule/`,
      photoUrl: LOGO,
      date,
      allDay: !startTime,
      startTime,
      endTime: null,
      startIso,
      endIso: null,
      venue: cfg.venue,
      address: 'University of Arkansas, Fayetteville, AR',
      lat: cfg.lat,
      lng: cfg.lng,
      types: ['Razorbacks', cfg.sport],
      city: 'Fayetteville',
      cost: '',
      ticketUrl: ticketMatch ? ticketMatch[1] : 'https://arkansasrazorbacks.com/tickets/',
    });
  }
  return events;
}

export async function fetchEvents() {
  const all = [];
  const seen = new Set();
  for (const cfg of SPORTS) {
    try {
      const res = await fetchWithTimeout(
        `https://arkansasrazorbacks.com/sport/${cfg.path}/schedule/`,
        { headers: { 'User-Agent': UA } }
      );
      if (!res.ok) continue;
      for (const e of parseSchedule(await res.text(), cfg)) {
        if (seen.has(e.id)) continue; // m-track/w-track can list the same meet
        seen.add(e.id);
        all.push(e);
      }
    } catch { /* one sport failing shouldn't sink the rest */ }
  }
  return all;
}
