/* Fayetteville Events — vanilla JS SPA */

const app = document.getElementById('app');
const modalRoot = document.getElementById('modalRoot');
let me = null; // signed-in user

// ---------- helpers ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const todayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

function fmtDateLong(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  });
}

function shiftDate(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function starsHtml(avg) {
  if (avg == null) return '';
  const full = Math.round(avg);
  return `<span class="stars">${'★'.repeat(full)}<span class="muted">${'★'.repeat(5 - full)}</span></span>`;
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3600);
}

// ---------- routing ----------

function navigate(hash) { location.hash = hash; }

function route() {
  closeModal();
  const hash = location.hash || '#/';
  let m;
  if ((m = hash.match(/^#\/day\/(\d{4}-\d{2}-\d{2})/))) return renderDay(m[1]);
  if ((m = hash.match(/^#\/map\/(\d{4}-\d{2}-\d{2})/))) return renderMap(m[1]);
  if ((m = hash.match(/^#\/month\/(\d{4}-\d{2})/))) return renderMonth(m[1]);
  if (hash.startsWith('#/mylist')) return renderMyList();
  return renderHome();
}
window.addEventListener('hashchange', route);

// ---------- month view ----------

async function renderMonth(month) {
  app.innerHTML = `<div class="loading">Loading calendar…</div>`;
  let days = {};
  try { ({ days } = await api(`/api/days?month=${month}`)); }
  catch (e) { toast(e.message); }

  const [y, mo] = month.split('-').map(Number);
  const first = new Date(y, mo - 1, 1);
  const daysInMonth = new Date(y, mo, 0).getDate();
  const monthName = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const prev = `${mo === 1 ? y - 1 : y}-${String(mo === 1 ? 12 : mo - 1).padStart(2, '0')}`;
  const next = `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}`;
  const today = todayStr();

  let cells = '';
  for (let i = 0; i < first.getDay(); i++) cells += `<div class="cal-cell empty"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${month}-${String(d).padStart(2, '0')}`;
    const count = days[dateStr] || 0;
    cells += `
      <button class="cal-cell${dateStr === today ? ' today' : ''}" data-date="${dateStr}">
        <span class="day-num">${d}</span>
        <span class="cal-count${count ? '' : ' zero'}">${count ? `${count} event${count > 1 ? 's' : ''}` : '—'}</span>
      </button>`;
  }

  app.innerHTML = `
    <div class="month-head">
      <h1>${monthName}</h1>
      <div class="month-nav">
        <button class="btn btn-ghost" id="prevMonth">← ${prev.slice(5)}</button>
        <button class="btn btn-ghost" id="nextMonth">${next.slice(5)} →</button>
      </div>
    </div>
    <div class="cal-grid">
      ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cal-dow">${d}</div>`).join('')}
      ${cells}
    </div>`;

  document.getElementById('prevMonth').onclick = () => navigate(`#/month/${prev}`);
  document.getElementById('nextMonth').onclick = () => navigate(`#/month/${next}`);
  app.querySelectorAll('.cal-cell[data-date]').forEach((c) => {
    c.onclick = () => navigate(`#/day/${c.dataset.date}`);
  });
}

// ---------- directions & saving ----------

// Opens Google Maps directions from the user's current location (Google asks
// for location services itself) with live ETA for the chosen travel mode.
function directionsUrl(ev, mode) {
  const dest = ev.lat != null && ev.lng != null
    ? `${ev.lat},${ev.lng}`
    : `${ev.venue ? ev.venue + ', ' : ''}${ev.address || ev.title + ', Fayetteville, AR'}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=${mode}`;
}

function directionsButtonsHtml(ev, cls = '') {
  if (!ev.address && !ev.venue && ev.lat == null) return '';
  return `
    <span class="dir-btns ${cls}">
      <a class="dir-btn" title="Walking directions + ETA" href="${directionsUrl(ev, 'walking')}" target="_blank" rel="noopener" onclick="event.stopPropagation()">🚶 Walk</a>
      <a class="dir-btn" title="Driving directions + ETA" href="${directionsUrl(ev, 'driving')}" target="_blank" rel="noopener" onclick="event.stopPropagation()">🚗 Drive</a>
      <a class="dir-btn" title="Bus/transit directions + ETA" href="${directionsUrl(ev, 'transit')}" target="_blank" rel="noopener" onclick="event.stopPropagation()">🚌 Bus</a>
    </span>`;
}

let mySaves = new Set();

async function toggleSave(instanceId, btn) {
  if (!me) { toast('Sign in to save events to your list.'); openAuthModal(); return; }
  try {
    const r = await api('/api/saves', { method: 'POST', body: { instanceId } });
    if (r.saved) mySaves.add(instanceId); else mySaves.delete(instanceId);
    if (btn) {
      btn.classList.toggle('saved', r.saved);
      btn.innerHTML = r.saved ? '★ Saved' : '☆ Save';
    }
    toast(r.saved ? 'Added to your list.' : 'Removed from your list.');
  } catch (e) { toast(e.message); }
}

function saveButtonHtml(instanceId) {
  const saved = mySaves.has(instanceId);
  return `<button class="save-btn${saved ? ' saved' : ''}" data-save="${esc(instanceId)}" onclick="event.stopPropagation()">${saved ? '★ Saved' : '☆ Save'}</button>`;
}

function bindSaveButtons(root) {
  root.querySelectorAll('[data-save]').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); toggleSave(b.dataset.save, b); };
  });
}

// ---------- day view ----------

let dayState = { events: [], type: 'All', q: '' };

async function renderDay(date) {
  app.innerHTML = `<div class="loading">Finding what's happening…</div>`;
  let events = [];
  try {
    const data = await api(`/api/events?date=${date}`);
    events = data.events;
    mySaves = new Set(data.mySaves || []);
  } catch (e) { toast(e.message); }
  dayState = { events, type: 'All', q: '' };

  const types = ['All', ...new Set(events.flatMap((e) => e.types))].slice(0, 12);

  app.innerHTML = `
    <div class="day-head">
      <div>
        <h1>${fmtDateLong(date)}</h1>
        <p class="sub">${events.length ? `${events.length} event${events.length > 1 ? 's' : ''} in and around Fayetteville` : 'Nothing on the books yet for this day'}</p>
      </div>
      <div class="day-nav">
        <button class="btn btn-ghost" id="prevDay">← Prev day</button>
        <button class="btn btn-ghost" id="calBtn">Calendar</button>
        <button class="btn btn-ghost" id="mapBtn">🗺 Map</button>
        <button class="btn btn-ghost" id="nextDay">Next day →</button>
      </div>
    </div>
    <div class="filters">
      ${types.map((t) => `<button class="chip${t === 'All' ? ' active' : ''}" data-type="${esc(t)}">${esc(t)}</button>`).join('')}
      <input class="search-box" id="daySearch" placeholder="Search events this day…" />
    </div>
    <div class="event-list" id="eventList"></div>`;

  document.getElementById('prevDay').onclick = () => navigate(`#/day/${shiftDate(date, -1)}`);
  document.getElementById('nextDay').onclick = () => navigate(`#/day/${shiftDate(date, 1)}`);
  document.getElementById('calBtn').onclick = () => navigate(`#/month/${date.slice(0, 7)}`);
  document.getElementById('mapBtn').onclick = () => navigate(`#/map/${date}`);
  document.getElementById('daySearch').oninput = (e) => { dayState.q = e.target.value.toLowerCase(); renderEventList(); };
  app.querySelectorAll('.chip').forEach((chip) => {
    chip.onclick = () => {
      app.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      dayState.type = chip.dataset.type;
      renderEventList();
    };
  });
  renderEventList();
}

function renderEventList() {
  const list = document.getElementById('eventList');
  const { events, type, q } = dayState;
  const filtered = events.filter((e) =>
    (type === 'All' || e.types.includes(type)) &&
    (!q || `${e.title} ${e.venue} ${e.description}`.toLowerCase().includes(q)));

  if (!filtered.length) {
    list.innerHTML = `
      <div class="empty-day">
        <h3>${events.length ? 'No matches for that filter' : 'A quiet day (so far)'}</h3>
        <p>${events.length ? 'Try clearing the search or picking another category.' : 'Check nearby days — or take it as a sign to explore downtown anyway.'}</p>
      </div>`;
    return;
  }

  list.innerHTML = filtered.map(eventCardHtml).join('');

  list.querySelectorAll('.event-card').forEach((card) => {
    card.onclick = () => openEventModal(card.dataset.id);
  });
  bindSaveButtons(list);
}

function eventCardHtml(e) {
  return `
    <article class="event-card" data-id="${esc(e.id)}">
      <div class="event-photo" ${e.photoUrl ? `style="background-image:url('${esc(e.photoUrl)}')"` : ''}>${e.photoUrl ? '' : esc(e.title[0] || 'F')}</div>
      <div class="event-body">
        <div class="event-top">
          <h3 class="event-title">${esc(e.title)}</h3>
          <span class="event-time">${e.allDay ? 'All day' : esc(e.startTime || '')}${e.endTime ? ` – ${esc(e.endTime)}` : ''}</span>
        </div>
        <div class="event-meta">
          ${e.venue ? `<span>📍 ${esc(e.venue)}${e.address ? ` · ${esc(e.address)}` : ''}</span>` : e.address ? `<span>📍 ${esc(e.address)}</span>` : ''}
          ${e.cost ? `<span>🎟 ${esc(e.cost)}</span>` : ''}
          <span>via ${esc(e.source)}</span>
        </div>
        <p class="event-desc">${esc(e.description)}</p>
        <div class="event-foot">
          <div class="type-chips">${e.types.map((t) => `<span class="type-chip">${esc(t)}</span>`).join('')}</div>
          <div class="event-actions">
            ${starsHtml(e.reviews.avg)}${e.reviews.count ? `<span class="review-count">${e.reviews.count} review${e.reviews.count > 1 ? 's' : ''}</span>` : ''}
            ${directionsButtonsHtml(e)}
            ${saveButtonHtml(e.id)}
            ${e.url ? `<a class="src-link" href="${esc(e.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Visit event site →</a>` : ''}
          </div>
        </div>
      </div>
    </article>`;
}

// ---------- home page ----------

let homeTab = 'all';

async function renderHome() {
  app.innerHTML = `
    <section class="hero">
      <div class="hero-inner">
        <p class="hero-kicker">Fayetteville, Arkansas</p>
        <h1>Every day has a story here.<br>Find yours.</h1>
        <p class="hero-sub">From Razorback game days to Gulley Park concert nights, farmers-market mornings
        to Dickson Street after dark — every event in town, on one calendar, reviewed by the neighbors
        who actually went.</p>
        <div class="hero-actions">
          <button class="btn btn-hero" id="heroToday">What's on today</button>
          <button class="btn btn-hero-ghost" id="heroCal">Browse the calendar</button>
        </div>
      </div>
    </section>
    <nav class="home-tabs" id="homeTabs"></nav>
    <div id="homeFeed"><div class="loading">Loading what's happening…</div></div>`;

  document.getElementById('heroToday').onclick = () => navigate(`#/day/${todayStr()}`);
  document.getElementById('heroCal').onclick = () => navigate(`#/month/${todayStr().slice(0, 7)}`);
  await loadHomeTab(homeTab);
}

async function loadHomeTab(tag) {
  homeTab = tag;
  const feed = document.getElementById('homeFeed');
  feed.innerHTML = `<div class="loading">Loading what's happening…</div>`;
  let data;
  try { data = await api(`/api/upcoming${tag === 'all' ? '' : `?tag=${tag}`}`); }
  catch (e) { toast(e.message); return; }
  mySaves = new Set(data.mySaves || []);

  const tabs = [{ tag: 'all', label: '📅 Everything' }, ...data.tabs];
  document.getElementById('homeTabs').innerHTML = tabs.map((t) =>
    `<button class="home-tab${t.tag === tag ? ' active' : ''}" data-tab="${t.tag}">${t.label}</button>`).join('');
  document.querySelectorAll('.home-tab').forEach((b) => { b.onclick = () => loadHomeTab(b.dataset.tab); });

  if (!data.events.length) {
    feed.innerHTML = `
      <div class="empty-day">
        <h3>Nothing in this window yet</h3>
        <p>Check the <a href="#/month/${todayStr().slice(0, 7)}">full calendar</a> — or try another tab.</p>
      </div>`;
    return;
  }

  const byDate = {};
  for (const e of data.events) (byDate[e.date] ??= []).push(e);
  feed.innerHTML = Object.entries(byDate).map(([date, evs]) => `
    <h2 class="list-date"><a href="#/day/${date}">${fmtDateLong(date)}</a></h2>
    <div class="event-list">${evs.map(eventCardHtml).join('')}</div>`).join('');

  feed.querySelectorAll('.event-card').forEach((card) => {
    card.onclick = () => openEventModal(card.dataset.id);
  });
  bindSaveButtons(feed);
}

// ---------- map view ----------

async function renderMap(date) {
  app.innerHTML = `<div class="loading">Loading map…</div>`;
  let events = [];
  try {
    const data = await api(`/api/events?date=${date}`);
    events = data.events;
    mySaves = new Set(data.mySaves || []);
  } catch (e) { toast(e.message); }
  const pinned = events.filter((e) => e.lat != null && e.lng != null);

  app.innerHTML = `
    <div class="day-head">
      <div>
        <h1>${fmtDateLong(date)} — Map</h1>
        <p class="sub">${pinned.length} of ${events.length} event${events.length === 1 ? '' : 's'} have a map location · tap a pin for details &amp; directions</p>
      </div>
      <div class="day-nav">
        <button class="btn btn-ghost" id="prevDay">← Prev day</button>
        <button class="btn btn-ghost" id="listBtn">📋 List</button>
        <button class="btn btn-ghost" id="nextDay">Next day →</button>
      </div>
    </div>
    <div id="mapCanvas"></div>
    ${events.length - pinned.length > 0 ? `
      <p class="map-note">Not on the map (no address published): ${events.filter((e) => e.lat == null || e.lng == null).map((e) => `<a href="#" data-open="${esc(e.id)}">${esc(e.title)}</a>`).join(' · ')}</p>` : ''}`;

  document.getElementById('prevDay').onclick = () => navigate(`#/map/${shiftDate(date, -1)}`);
  document.getElementById('nextDay').onclick = () => navigate(`#/map/${shiftDate(date, 1)}`);
  document.getElementById('listBtn').onclick = () => navigate(`#/day/${date}`);
  app.querySelectorAll('[data-open]').forEach((a) => {
    a.onclick = (e) => { e.preventDefault(); openEventModal(a.dataset.open); };
  });

  if (typeof L === 'undefined') {
    document.getElementById('mapCanvas').innerHTML = '<p class="loading">Map library failed to load. Check your connection.</p>';
    return;
  }
  const map = L.map('mapCanvas').setView([36.0626, -94.1574], 13); // downtown Fayetteville
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const markers = [];
  for (const e of pinned) {
    const marker = L.marker([e.lat, e.lng]).addTo(map);
    marker.bindPopup(`
      <div class="map-pop">
        <strong>${esc(e.title)}</strong><br>
        <span class="map-pop-time">${e.allDay ? 'All day' : esc(e.startTime || '')}${e.endTime ? ` – ${esc(e.endTime)}` : ''}</span>
        ${e.venue ? `<br>📍 ${esc(e.venue)}` : ''}
        <div class="map-pop-dirs">${directionsButtonsHtml(e)}</div>
        <button class="btn btn-primary map-pop-btn" data-open="${esc(e.id)}">Details</button>
      </div>`);
    markers.push(marker);
  }
  map.on('popupopen', (ev) => {
    const btn = ev.popup.getElement().querySelector('[data-open]');
    if (btn) btn.onclick = () => openEventModal(btn.dataset.open);
  });
  if (markers.length) map.fitBounds(L.featureGroup(markers).getBounds().pad(0.2), { maxZoom: 15 });
}

// ---------- my list ----------

async function renderMyList() {
  if (!me) {
    app.innerHTML = `
      <div class="empty-day" style="margin-top:24px">
        <h3>Your list lives behind a sign-in</h3>
        <p>Create a free account to save events you want to attend and find them again here.</p>
        <p><button class="btn btn-primary btn-lg" id="listSignIn">Sign in / Create account</button></p>
      </div>`;
    document.getElementById('listSignIn').onclick = openAuthModal;
    return;
  }
  app.innerHTML = `<div class="loading">Loading your list…</div>`;
  let events = [];
  try { ({ events } = await api('/api/saves')); }
  catch (e) { toast(e.message); }
  mySaves = new Set(events.map((e) => e.id));

  const today = todayStr();
  const upcoming = events.filter((e) => e.date >= today);
  const past = events.filter((e) => e.date < today);

  const group = (list) => {
    const byDate = {};
    for (const e of list) (byDate[e.date] ??= []).push(e);
    return Object.entries(byDate).map(([date, evs]) => `
      <h2 class="list-date"><a href="#/day/${date}">${fmtDateLong(date)}</a></h2>
      <div class="event-list">${evs.map(myListCard).join('')}</div>`).join('');
  };

  app.innerHTML = `
    <div class="day-head">
      <div>
        <h1>★ My List</h1>
        <p class="sub">${upcoming.length ? `${upcoming.length} upcoming event${upcoming.length > 1 ? 's' : ''} saved` : 'Nothing saved yet — hit ☆ Save on any event.'}</p>
      </div>
      <div class="day-nav"><button class="btn btn-ghost" id="calBtn">Calendar</button></div>
    </div>
    ${group(upcoming)}
    ${past.length ? `<h2 class="list-date muted-head">Past events you saved</h2>${group(past)}` : ''}`;

  document.getElementById('calBtn').onclick = () => navigate(`#/month/${today.slice(0, 7)}`);
  app.querySelectorAll('.event-card').forEach((card) => {
    card.onclick = () => openEventModal(card.dataset.id);
  });
  bindSaveButtons(app);
}

function myListCard(e) {
  return `
    <article class="event-card compact" data-id="${esc(e.id)}">
      <div class="event-body">
        <div class="event-top">
          <h3 class="event-title">${esc(e.title)}</h3>
          <span class="event-time">${e.allDay ? 'All day' : esc(e.startTime || '')}${e.endTime ? ` – ${esc(e.endTime)}` : ''}</span>
        </div>
        <div class="event-meta">
          ${e.venue || e.address ? `<span>📍 ${esc([e.venue, e.address].filter(Boolean).join(' · '))}</span>` : ''}
          <span>via ${esc(e.source)}</span>
        </div>
        <div class="event-foot">
          <div class="event-actions">
            ${directionsButtonsHtml(e)}
            ${saveButtonHtml(e.id)}
            ${e.url ? `<a class="src-link" href="${esc(e.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Event site →</a>` : ''}
          </div>
        </div>
      </div>
    </article>`;
}

// ---------- event detail modal ----------

function closeModal() { modalRoot.innerHTML = ''; }

function modalShell(inner) {
  modalRoot.innerHTML = `
    <div class="modal-overlay" id="overlay">
      <div class="modal">
        <button class="modal-close" id="modalClose">✕</button>
        ${inner}
      </div>
    </div>`;
  document.getElementById('modalClose').onclick = closeModal;
  document.getElementById('overlay').onclick = (e) => { if (e.target.id === 'overlay') closeModal(); };
}

async function openEventModal(id) {
  modalShell(`<div class="modal-body"><div class="loading">Loading event…</div></div>`);
  let data;
  try { data = await api(`/api/event/${encodeURIComponent(id)}`); }
  catch (e) { toast(e.message); closeModal(); return; }
  const { event: ev, reviews, summary, mine, signedIn } = data;

  const mapsUrl = ev.address || ev.venue
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ev.venue ? ev.venue + ', ' : ''}${ev.address || 'Fayetteville, AR'}`)}`
    : null;

  modalShell(`
    <div class="modal-hero" ${ev.photoUrl ? `style="background-image:url('${esc(ev.photoUrl)}')"` : ''}></div>
    <div class="modal-body">
      <h2>${esc(ev.title)}</h2>
      <div>${starsHtml(summary.avg)}${summary.count ? `<span class="review-count">${summary.avg} · ${summary.count} verified review${summary.count > 1 ? 's' : ''}</span>` : `<span class="review-count">No reviews yet</span>`}</div>
      <div class="meta-table">
        <div class="meta-row"><span class="k">When</span><span>${fmtDateLong(ev.date)}${ev.allDay ? ' · All day' : ev.startTime ? ` · ${esc(ev.startTime)}${ev.endTime ? ` – ${esc(ev.endTime)}` : ''}` : ''}</span></div>
        ${ev.venue || ev.address ? `<div class="meta-row"><span class="k">Where</span><span>${esc([ev.venue, ev.address].filter(Boolean).join(' — '))}${mapsUrl ? ` · <a href="${mapsUrl}" target="_blank" rel="noopener">Map</a>` : ''}</span></div>` : ''}
        <div class="meta-row"><span class="k">Type</span><span>${ev.types.map(esc).join(', ')}</span></div>
        ${ev.cost ? `<div class="meta-row"><span class="k">Cost</span><span>${esc(ev.cost)}</span></div>` : ''}
        <div class="meta-row"><span class="k">Source</span><span>${esc(ev.source)}</span></div>
      </div>
      <p class="full-desc">${esc(ev.description)}</p>
      <div class="detail-actions">
        ${ev.url ? `<a class="btn btn-primary btn-lg" href="${esc(ev.url)}" target="_blank" rel="noopener" style="text-decoration:none">Visit event site →</a>` : ''}
        ${ev.ticketUrl && ev.ticketUrl !== ev.url ? `<a class="btn btn-ghost btn-lg" href="${esc(ev.ticketUrl)}" target="_blank" rel="noopener" style="text-decoration:none">Tickets</a>` : ''}
        ${saveButtonHtml(ev.id)}
      </div>
      ${ev.address || ev.venue || ev.lat != null ? `
      <div class="detail-directions">
        <span class="dir-label">Get there:</span>
        ${directionsButtonsHtml(ev)}
        <span class="dir-eta-note">Opens Google Maps from your location with live ETA</span>
      </div>` : ''}
      <div class="review-section" id="reviewSection"></div>
    </div>`);

  if (mine.saved) mySaves.add(ev.id); else if (signedIn) mySaves.delete(ev.id);
  const modalSave = modalRoot.querySelector('[data-save]');
  if (modalSave) {
    modalSave.classList.toggle('saved', mine.saved);
    modalSave.innerHTML = mine.saved ? '★ Saved' : '☆ Save';
    modalSave.onclick = (e) => { e.stopPropagation(); toggleSave(ev.id, modalSave); };
  }

  renderReviewSection(ev, reviews, mine, signedIn);
}

function renderReviewSection(ev, reviews, mine, signedIn) {
  const sec = document.getElementById('reviewSection');
  if (!sec) return;

  let formHtml = '';
  if (!signedIn) {
    formHtml = `<div class="checkin-note">👋 <strong>Been to this event?</strong> <a href="#" id="reviewSignIn">Sign in</a>, check in while you're there, and share what it was like.</div>`;
  } else if (!mine.checkedIn) {
    formHtml = `
      <div class="checkin-note">
        ✅ <strong>Reviews are attendee-only.</strong> Tap check-in while you're at the event${ev.lat != null ? ' — we’ll verify your location against the venue' : ' during the event window'} to unlock reviewing.
        <div style="margin-top:10px"><button class="btn btn-primary" id="checkinBtn">📍 Check in at this event</button></div>
      </div>`;
  } else {
    formHtml = `
      <div class="review-form">
        <strong>${mine.reviewed ? 'Update your review' : 'You’re checked in — leave a review'}</strong>
        <div class="star-input" id="starInput">${[1, 2, 3, 4, 5].map((n) => `<span data-v="${n}">★</span>`).join('')}</div>
        <textarea id="reviewText" placeholder="What was it like? Crowds, parking, vibe, worth it?"></textarea>
        <p class="form-error" id="reviewErr"></p>
        <button class="btn btn-primary" id="reviewSubmit">${mine.reviewed ? 'Update review' : 'Post review'}</button>
      </div>`;
  }

  sec.innerHTML = `
    <h3>Reviews</h3>
    <p class="review-explain">Every review comes from someone who checked in at the event — real word of mouth, not drive-by ratings.</p>
    ${formHtml}
    ${reviews.length ? reviews.map((r) => `
      <div class="review-item">
        <div class="review-head">
          <span class="review-author">${esc(r.author)}</span>
          <span class="verify-badge ${r.checkin_method === 'geo' ? 'geo' : 'time'}">${r.checkin_method === 'geo' ? '✓ Location-verified attendee' : '✓ Checked-in attendee'}</span>
          ${starsHtml(r.rating)}
          <span class="review-date">${new Date(r.created_at + 'Z').toLocaleDateString()}</span>
        </div>
        ${r.body ? `<p class="review-body">${esc(r.body)}</p>` : ''}
      </div>`).join('') : `<p class="review-explain" style="margin-top:12px">No reviews yet — be the first once you've gone.</p>`}`;

  const signInLink = document.getElementById('reviewSignIn');
  if (signInLink) signInLink.onclick = (e) => { e.preventDefault(); closeModal(); openAuthModal(); };

  const checkinBtn = document.getElementById('checkinBtn');
  if (checkinBtn) checkinBtn.onclick = () => doCheckin(ev);

  const starInput = document.getElementById('starInput');
  if (starInput) {
    let rating = 0;
    starInput.querySelectorAll('span').forEach((s) => {
      s.onclick = () => {
        rating = Number(s.dataset.v);
        starInput.querySelectorAll('span').forEach((x) => x.classList.toggle('on', Number(x.dataset.v) <= rating));
      };
    });
    document.getElementById('reviewSubmit').onclick = async () => {
      const err = document.getElementById('reviewErr');
      err.textContent = '';
      if (!rating) { err.textContent = 'Pick a star rating first.'; return; }
      try {
        await api('/api/reviews', { method: 'POST', body: { eventKey: ev.eventKey, rating, body: document.getElementById('reviewText').value } });
        toast('Review posted. Thanks for spreading the word!');
        openEventModal(ev.id);
      } catch (e2) { err.textContent = e2.message; }
    };
  }
}

async function doCheckin(ev) {
  const btn = document.getElementById('checkinBtn');
  btn.disabled = true;
  btn.textContent = 'Checking in…';

  const finish = async (pos) => {
    try {
      const body = { instanceId: ev.id };
      if (pos) { body.lat = pos.coords.latitude; body.lng = pos.coords.longitude; }
      const r = await api('/api/checkin', { method: 'POST', body });
      toast(r.method === 'geo' ? '✓ Checked in — location verified!' : '✓ Checked in!');
      openEventModal(ev.id);
    } catch (e) {
      toast(e.message);
      btn.disabled = false;
      btn.textContent = '📍 Check in at this event';
    }
  };

  if (ev.lat != null && navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => finish(pos),
      () => finish(null),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  } else {
    finish(null);
  }
}

// ---------- auth ----------

function openAuthModal() {
  const form = (mode) => `
    <div class="auth-form">
      ${mode === 'register' ? `<label>Display name<input id="authName" placeholder="How reviews will show your name" /></label>` : ''}
      <label>Email<input id="authEmail" type="email" placeholder="you@example.com" /></label>
      <label>Password<input id="authPass" type="password" placeholder="${mode === 'register' ? 'At least 8 characters' : 'Your password'}" /></label>
      <p class="form-error" id="authErr"></p>
      <button class="btn btn-primary btn-lg" id="authSubmit">${mode === 'register' ? 'Create account' : 'Sign in'}</button>
    </div>`;

  modalShell(`
    <div class="auth-tabs">
      <button id="tabLogin" class="active">Sign in</button>
      <button id="tabRegister">Create account</button>
    </div>
    <div id="authFormWrap">${form('login')}</div>`);

  let mode = 'login';
  const wrap = () => document.getElementById('authFormWrap');
  const bind = () => {
    document.getElementById('authSubmit').onclick = async () => {
      const err = document.getElementById('authErr');
      err.textContent = '';
      try {
        const body = {
          email: document.getElementById('authEmail').value,
          password: document.getElementById('authPass').value,
        };
        if (mode === 'register') body.name = document.getElementById('authName').value;
        const r = await api(`/api/auth/${mode === 'register' ? 'register' : 'login'}`, { method: 'POST', body });
        me = r.user;
        updateAuthUi();
        closeModal();
        route(); // re-fetch current page with the session (saved states etc.)
        toast(`Welcome${mode === 'register' ? '' : ' back'}, ${me.name}!`);
      } catch (e) { err.textContent = e.message; }
    };
    wrap().querySelectorAll('input').forEach((i) => {
      i.onkeydown = (e) => { if (e.key === 'Enter') document.getElementById('authSubmit').click(); };
    });
  };
  document.getElementById('tabLogin').onclick = (e) => {
    mode = 'login';
    e.target.classList.add('active'); document.getElementById('tabRegister').classList.remove('active');
    wrap().innerHTML = form('login'); bind();
  };
  document.getElementById('tabRegister').onclick = (e) => {
    mode = 'register';
    e.target.classList.add('active'); document.getElementById('tabLogin').classList.remove('active');
    wrap().innerHTML = form('register'); bind();
  };
  bind();
}

function updateAuthUi() {
  const btn = document.getElementById('authBtn');
  if (me) {
    btn.textContent = `${me.name} · Sign out`;
    btn.onclick = async () => {
      await api('/api/auth/logout', { method: 'POST' });
      me = null;
      mySaves = new Set();
      updateAuthUi();
      route();
      toast('Signed out.');
    };
  } else {
    btn.textContent = 'Sign in';
    btn.onclick = openAuthModal;
  }
}

// ---------- header controls & boot ----------

document.getElementById('todayBtn').onclick = () => navigate(`#/day/${todayStr()}`);
document.getElementById('myListBtn').onclick = () => navigate('#/mylist');
document.getElementById('dateJump').onchange = (e) => { if (e.target.value) navigate(`#/day/${e.target.value}`); };

(async function boot() {
  try { ({ user: me } = await api('/api/auth/me')); } catch { /* not signed in */ }
  updateAuthUi();
  route();
})();
