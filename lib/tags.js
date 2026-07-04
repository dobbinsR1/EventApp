// Browse-tab tags computed per event. These power the home-page tabs
// ("Free", "Buy Tickets", "Local Hosted", ...) so visitors can browse by
// vibe instead of scrolling everything.

export const TAB_DEFS = [
  { tag: 'razorbacks', label: '🐗 Razorbacks', horizonDays: 240 },
  { tag: 'free', label: '🆓 Free Attendance', horizonDays: 21 },
  { tag: 'tickets', label: '🎟 Buy Tickets', horizonDays: 45 },
  { tag: 'local', label: '🏡 Local Hosted', horizonDays: 21 },
  { tag: 'concerts', label: '🎸 Concerts', horizonDays: 45 },
  { tag: 'family', label: '👨‍👩‍👧 Family Friendly', horizonDays: 21 },
];

const LOCAL_SOURCES = new Set(['Meetup', 'City of Fayetteville']);
const LOCAL_TYPES = new Set(['Community', 'Groups & Meetups', 'City & Government']);
const FAMILY_TYPES = new Set(['Family & Education', 'Festivals']);
const FAMILY_RE = /family|kids?|child|all ages|story ?time|library|puppet|petting|junior/i;
const CONCERT_RE = /concert|live music|symphony|orchestra|album release/i;

export function computeTags(e) {
  const tags = [];
  const types = e.types || [];
  if (e.source === 'Arkansas Razorbacks' || types.includes('Razorbacks')) tags.push('razorbacks');
  if (/free/i.test(e.cost || '')) tags.push('free');
  if (e.ticketUrl || /\$\d/.test(e.cost || '')) tags.push('tickets');
  if (LOCAL_SOURCES.has(e.source) || types.some((t) => LOCAL_TYPES.has(t))) tags.push('local');
  if (types.includes('Live Music') || CONCERT_RE.test(e.title)) tags.push('concerts');
  if (types.some((t) => FAMILY_TYPES.has(t)) || FAMILY_RE.test(e.title)) tags.push('family');
  return tags;
}
