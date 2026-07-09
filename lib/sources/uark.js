// University of Arkansas public events calendar (Localist API).
// Docs: https://developer.localist.com/doc/api — read-only, no key required.
import { fetchWithTimeout, localDateStr, localTimeStr, stripHtml } from '../util.js';

const API = 'https://calendars.uark.edu/api/2/events';
const DAYS_AHEAD = 120;

export const sourceName = 'University of Arkansas Calendar';

export async function fetchEvents() {
  const events = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages && page <= 10) {
    const url = `${API}?days=${DAYS_AHEAD}&pp=100&page=${page}`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error(`UARK API ${res.status}`);
    const data = await res.json();
    totalPages = data.page?.total ?? 1;
    for (const wrapper of data.events ?? []) {
      const e = wrapper.event;
      if (!e || e.status !== 'live') continue;
      for (const iw of e.event_instances ?? []) {
        const inst = iw.event_instance;
        if (!inst?.start) continue;
        const start = new Date(inst.start);
        const end = inst.end ? new Date(inst.end) : null;
        const date = localDateStr(start);
        const geo = e.geo ?? {};
        const types = (e.filters?.event_types ?? []).map((t) => t.name);
        events.push({
          id: `uark-${inst.id}`,
          eventKey: `uark-${e.id}`,
          source: sourceName,
          title: e.title,
          description: (e.description_text || stripHtml(e.description) || '').trim(),
          url: e.localist_url || e.url || e.ticket_url || '',
          photoUrl: e.photo_url || null,
          date,
          allDay: !!inst.all_day,
          startTime: inst.all_day ? null : localTimeStr(start),
          endTime: end && !inst.all_day ? localTimeStr(end) : null,
          startIso: inst.start,
          endIso: inst.end || null,
          venue: e.location_name || e.location || '',
          address: e.address || [geo.street, geo.city, geo.state].filter(Boolean).join(', '),
          lat: geo.latitude ? Number(geo.latitude) : null,
          lng: geo.longitude ? Number(geo.longitude) : null,
          types: types.length ? types : ['Campus & Community'],
          city: 'Fayetteville',
          cost: e.free ? 'Free' : (e.ticket_cost || ''),
          ticketUrl: e.ticket_url || '',
        });
      }
    }
    page += 1;
  }
  return events;
}
