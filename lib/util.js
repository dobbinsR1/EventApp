export const TZ = 'America/Chicago';

// YYYY-MM-DD for a Date in Fayetteville local time
export function localDateStr(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(date);
}

// "h:mm AM/PM" for a Date in Fayetteville local time
export function localTimeStr(date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hour: 'numeric', minute: '2-digit',
  }).format(date);
}

export function stripHtml(html) {
  if (!html) return '';
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/[ \t]+/g, ' ').trim();
}

export function decodeEntities(s) {
  if (!s) return '';
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

// Distance between two lat/lng points in meters (haversine)
export function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const CITIES = ['Fayetteville', 'Springdale', 'Rogers'];

// Map a free-text locality/address to one of our city pages.
export function normalizeCity(s, fallback = 'Fayetteville') {
  const t = (s || '').toLowerCase();
  for (const c of CITIES) if (t.includes(c.toLowerCase())) return c;
  return fallback;
}

export async function fetchWithTimeout(url, opts = {}, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}
