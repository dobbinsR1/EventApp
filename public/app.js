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

let curCity = localStorage.getItem('city') || 'Fayetteville';

async function api(path, opts = {}) {
  // Event-browsing endpoints are always scoped to the selected city.
  if (/^\/api\/(events|days|upcoming)\b/.test(path)) {
    path += `${path.includes('?') ? '&' : '?'}city=${encodeURIComponent(curCity)}`;
  }
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function setCity(city) {
  if (city === curCity) return;
  curCity = city;
  localStorage.setItem('city', city);
  homeCache = null;
  searchData = null;
  drawCityBar();
  route();
  toast(`Now browsing ${city}.`);
}

function drawCityBar() {
  document.querySelectorAll('.city-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.city === curCity);
  });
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
  document.getElementById('myListBtn')?.classList.toggle('active', hash.startsWith('#/mylist'));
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

// ---------- day view: category dropdowns above a pinned map ----------

const DAY_GROUPS = [
  { key: 'razorbacks', label: '🐗 Razorbacks', color: '#9d2235', match: (e) => (e.tags || []).includes('razorbacks') },
  { key: 'concerts', label: '🎸 Music & Nightlife', color: '#d6336c', match: (e) => (e.tags || []).includes('concerts') || e.types.includes('Nightlife') || e.types.includes('Live Music') },
  { key: 'family', label: '👨‍👩‍👧 Family & Festivals', color: '#e8590c', match: (e) => (e.tags || []).includes('family') },
  { key: 'outdoors', label: '⛰️ Outdoors', color: '#4a6741', match: (e) => (e.tags || []).includes('outdoors') },
  { key: 'games', label: '🎲 Games, Food & Social', color: '#8a6d0f', match: (e) => e.types.some((t) => ['Games & Trivia', 'Food & Drink', 'Groups & Meetups', 'Community'].includes(t)) },
  { key: 'campus', label: '🎓 Campus & Classes', color: '#47597a', match: (e) => e.source === 'University of Arkansas Calendar' || e.types.some((t) => ['Classes & Workshops', 'Business'].includes(t)) },
  { key: 'city', label: '🏛 City & Everything Else', color: '#3d3a34', match: () => true },
];
const CITY_CENTERS = {
  Fayetteville: [36.0626, -94.1574],
  Springdale: [36.1867, -94.1288],
  Rogers: [36.3320, -94.1185],
};

const dayView = { events: [], sel: null, markers: {}, map: null };

async function renderDay(date) {
  app.innerHTML = `<div class="loading">Finding what's happening…</div>`;
  let events = [];
  try {
    const data = await api(`/api/events?date=${date}`);
    events = data.events;
    mySaves = new Set(data.mySaves || []);
  } catch (e) { toast(e.message); }
  dayView.events = events;
  dayView.sel = null;
  dayView.markers = {};

  // Assign each event to its first matching dropdown group.
  const grouped = new Map(DAY_GROUPS.map((g) => [g.key, []]));
  for (const e of events) grouped.get(DAY_GROUPS.find((g) => g.match(e)).key).push(e);
  const firstOpen = DAY_GROUPS.find((g) => grouped.get(g.key).length)?.key;

  const pinned = events.filter((e) => e.lat != null && e.lng != null);

  app.innerHTML = `
    <div class="day-head">
      <div>
        <h1>${fmtDateLong(date)}</h1>
        <p class="sub">${events.length ? `${events.length} event${events.length > 1 ? 's' : ''} in and around ${esc(curCity)} · tap an event to light it up on the map` : `Nothing on the books yet for this day in ${esc(curCity)}`}</p>
      </div>
      <div class="day-nav">
        <button class="btn btn-ghost" id="prevDay">← Prev day</button>
        <button class="btn btn-ghost" id="dayCalBtn">Calendar</button>
        <button class="btn btn-ghost" id="nextDay">Next day →</button>
      </div>
    </div>
    ${events.length ? `
    <div class="acc-tools">
      <button class="acc-toggle-all" id="expandAll">Expand all</button>
      <button class="acc-toggle-all" id="collapseAll">Collapse all</button>
    </div>` : ''}
    <div class="acc-list" id="accList">
      ${DAY_GROUPS.filter((g) => grouped.get(g.key).length).map((g) => {
        const evs = grouped.get(g.key);
        return `
        <section class="acc-section${g.key === firstOpen ? ' open' : ''}" data-group="${g.key}">
          <button class="acc-bar" style="border-left-color:${g.color}" aria-expanded="${g.key === firstOpen}">
            <span class="acc-label">${g.label}</span>
            <span class="acc-count" style="background:${g.color}">${evs.length}</span>
            <span class="acc-chev">▾</span>
          </button>
          <div class="acc-body">
            ${evs.map((e) => `
              <div class="acc-row" data-id="${esc(e.id)}">
                <span class="acc-time">${e.allDay ? 'All day' : esc(shortTime(e))}</span>
                <div class="acc-main">
                  <strong>${esc(e.title)}</strong>
                  <div class="acc-meta">${esc([e.venue || e.address, `via ${e.source}`].filter(Boolean).join(' · '))}</div>
                </div>
                ${priceHtml(e)}
                <button class="acc-details" data-detail="${esc(e.id)}">Details</button>
                ${saveButtonHtml(e.id)}
              </div>`).join('')}
          </div>
        </section>`;
      }).join('') || `<div class="empty-day"><h3>A quiet day (so far)</h3><p>Check nearby days — or take it as a sign to explore anyway.</p></div>`}
    </div>
    ${events.length ? `
    <div class="day-map-wrap">
      <div id="dayMap"></div>
      <p class="map-note">${pinned.length} of ${events.length} events have a map pin${events.length - pinned.length ? ' — the rest didn’t publish an address' : ''}. Grey pin = event · red pin = your selection.</p>
    </div>` : ''}`;

  document.getElementById('prevDay').onclick = () => navigate(`#/day/${shiftDate(date, -1)}`);
  document.getElementById('nextDay').onclick = () => navigate(`#/day/${shiftDate(date, 1)}`);
  document.getElementById('dayCalBtn').onclick = () => navigate(`#/month/${date.slice(0, 7)}`);

  app.querySelectorAll('.acc-bar').forEach((bar) => {
    bar.onclick = () => {
      const open = bar.closest('.acc-section').classList.toggle('open');
      bar.setAttribute('aria-expanded', String(open));
    };
  });
  const setAll = (open) => app.querySelectorAll('.acc-section').forEach((s) => {
    s.classList.toggle('open', open);
    s.querySelector('.acc-bar').setAttribute('aria-expanded', String(open));
  });
  const expandAll = document.getElementById('expandAll');
  if (expandAll) expandAll.onclick = () => setAll(true);
  const collapseAll = document.getElementById('collapseAll');
  if (collapseAll) collapseAll.onclick = () => setAll(false);
  app.querySelectorAll('.acc-details').forEach((b) => {
    b.onclick = (ev) => { ev.stopPropagation(); openEventModal(b.dataset.detail); };
  });
  app.querySelectorAll('.acc-row').forEach((row) => {
    row.onclick = (ev) => {
      if (ev.target.closest('a,[data-save],.acc-details')) return;
      selectDayEvent(row.dataset.id);
    };
  });
  bindSaveButtons(app);

  if (events.length && typeof L !== 'undefined') buildDayMap(pinned);
}

function buildDayMap(pinned) {
  const map = L.map('dayMap').setView(CITY_CENTERS[curCity] || CITY_CENTERS.Fayetteville, 13);
  dayView.map = map;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const markers = [];
  for (const e of pinned) {
    const icon = L.divIcon({
      className: 'pin-wrap',
      html: `<div class="map-pin" id="pin-${esc(e.id)}"></div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 24],
      popupAnchor: [0, -22],
    });
    const m = L.marker([e.lat, e.lng], { icon }).addTo(map);
    m.bindPopup(`
      <div class="map-pop">
        <strong>${esc(e.title)}</strong><br>
        <span class="map-pop-time">${e.allDay ? 'All day' : esc(shortTime(e))}</span>
        ${e.venue ? `<br>📍 ${esc(e.venue)}` : ''}
        <div class="map-pop-dirs">${directionsButtonsHtml(e)}</div>
        <button class="btn btn-primary map-pop-btn" data-open="${esc(e.id)}">Details</button>
      </div>`);
    m.on('click', () => selectDayEvent(e.id, { fromPin: true }));
    dayView.markers[e.id] = m;
    markers.push(m);
  }
  map.on('popupopen', (ev) => {
    const btn = ev.popup.getElement().querySelector('[data-open]');
    if (btn) btn.onclick = () => openEventModal(btn.dataset.open);
  });
  if (markers.length) map.fitBounds(L.featureGroup(markers).getBounds().pad(0.25), { maxZoom: 14 });
}

function selectDayEvent(id, { fromPin = false } = {}) {
  dayView.sel = id;
  document.querySelectorAll('.acc-row').forEach((r) => r.classList.toggle('selected', r.dataset.id === id));
  document.querySelectorAll('.map-pin').forEach((p) => p.classList.remove('red'));
  const pin = document.getElementById(`pin-${id}`);
  const marker = dayView.markers[id];
  if (pin && marker) {
    pin.classList.add('red');
    if (!fromPin) {
      dayView.map.panTo(marker.getLatLng());
      marker.openPopup();
      document.getElementById('dayMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  } else if (!fromPin) {
    toast('This event didn’t publish an address — no pin, but Details has everything.');
  }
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

// ---------- home page (design: "Fayetteville Events Site") ----------

// ---------- taste quiz (optional at sign-up) ----------

const QUIZ_STEPS = [
  {
    q: 'What do you love doing?',
    hint: 'Pick as many as you like',
    options: [
      { k: 'live_music', label: '🎸 Live music & shows' },
      { k: 'razorbacks', label: '🐗 Razorback game days' },
      { k: 'outdoors', label: '⛰️ Trails, lakes & rivers' },
      { k: 'games', label: '🎲 Game nights & trivia' },
      { k: 'arts', label: '🎭 Arts & theatre' },
      { k: 'classes', label: '🛠 Classes & workshops' },
      { k: 'family', label: '🎡 Family outings' },
      { k: 'festivals', label: '🎪 Festivals & markets' },
      { k: 'community', label: '🤝 Community & meetups' },
    ],
  },
  {
    q: 'What sounds delicious?',
    hint: 'We’ll surface the tasty stuff',
    options: [
      { k: 'food_markets', label: '🌮 Food trucks & markets' },
      { k: 'beer', label: '🍺 Breweries & craft beer' },
      { k: 'coffee', label: '☕ Coffee shops' },
      { k: 'cocktails', label: '🍷 Wine & cocktails' },
      { k: 'foodie', label: '🍽 Foodie dinners & pop-ups' },
    ],
  },
  {
    q: 'Your perfect night out?',
    hint: 'Dream a little',
    options: [
      { k: 'live_music', k2: 'nightlife', label: '🎶 Concert under the lights' },
      { k: 'nightlife', k2: 'beer', label: '🍻 Dickson Street crawl' },
      { k: 'arts', k2: 'foodie', label: '🎭 Dinner and a show' },
      { k: 'games', label: '🎲 Game night with friends' },
      { k: 'outdoors', label: '🌄 Sunset on a trail' },
      { k: 'razorbacks', label: '🏟 Game day at the stadium' },
      { k: 'family', label: '🧒 Family adventure' },
    ],
  },
];

function openTasteQuiz(preselected = []) {
  let step = 0;
  const picked = new Set(preselected);

  const draw = () => {
    const s = QUIZ_STEPS[step];
    modalShell(`
      <div class="modal-body quiz">
        <p class="quiz-progress">Curate my feed · ${step + 1} of ${QUIZ_STEPS.length}</p>
        <h2>${s.q}</h2>
        <p class="review-explain">${s.hint} — you can skip this and still use everything.</p>
        <div class="quiz-chips">
          ${s.options.map((o, i) => {
            const on = picked.has(o.k) && (!o.k2 || picked.has(o.k2));
            return `<button class="quiz-chip${on ? ' on' : ''}" data-i="${i}">${o.label}</button>`;
          }).join('')}
        </div>
        <div class="quiz-actions">
          <button class="btn btn-ghost" id="quizSkip">${step < QUIZ_STEPS.length - 1 ? 'Skip' : 'Skip this one'}</button>
          <span style="flex:1"></span>
          ${step > 0 ? '<button class="btn btn-ghost" id="quizBack">← Back</button>' : ''}
          <button class="btn btn-primary" id="quizNext">${step < QUIZ_STEPS.length - 1 ? 'Next →' : '✨ Save my tastes'}</button>
        </div>
      </div>`);

    modalRoot.querySelectorAll('.quiz-chip').forEach((chip) => {
      chip.onclick = () => {
        const o = s.options[Number(chip.dataset.i)];
        const on = chip.classList.toggle('on');
        for (const k of [o.k, o.k2].filter(Boolean)) {
          if (on) picked.add(k); else picked.delete(k);
        }
      };
    });
    const advance = () => { if (step < QUIZ_STEPS.length - 1) { step += 1; draw(); } else save(); };
    document.getElementById('quizSkip').onclick = advance;
    document.getElementById('quizNext').onclick = advance;
    const back = document.getElementById('quizBack');
    if (back) back.onclick = () => { step -= 1; draw(); };
  };

  const save = async () => {
    try {
      const r = await api('/api/prefs', { method: 'POST', body: { interests: [...picked] } });
      me.hasPrefs = !!r.interests;
      homeCache = null;
      closeModal();
      if (r.interests) {
        homeTab = 'foryou';
        toast('✨ Tastes saved — your For You feed is live.');
      } else {
        toast('No worries — you can set tastes anytime from the For You tab.');
      }
      if (!location.hash || location.hash === '#/') renderHome(); else navigate('#/');
    } catch (e) { toast(e.message); }
  };

  draw();
}

const HOME_TABS = [
  { tag: 'all', label: 'Everything', color: '#3d3a34' },
  { tag: 'razorbacks', label: '🐗 Razorbacks', color: '#9d2235' },
  { tag: 'outdoors', label: '⛰️ Outdoors', color: '#4a6741' },
  { tag: 'concerts', label: '🎸 Concerts', color: '#d6336c' },
  { tag: 'tickets', label: '🎟 Buy Tickets', color: '#8a6d0f' },
  { tag: 'free', label: '🆓 Free', color: '#2e7d4f' },
  { tag: 'family', label: '👨‍👩‍👧 Family', color: '#e8590c' },
];
const TAG_SOFT = {
  razorbacks: '#f7e9ec', outdoors: '#eaf0e6', concerts: '#fbe4ec',
  tickets: '#fbf4dc', free: '#ecf4ee', family: '#fdeee2', all: '#efece5',
};
const CAT_ORDER = ['razorbacks', 'concerts', 'outdoors', 'family', 'free', 'tickets'];

const FORYOU_TAB = { tag: 'foryou', label: '✨ For You', color: '#6f42c1' };
const homeTabs = () => (me ? [FORYOU_TAB, ...HOME_TABS] : HOME_TABS);

function catOf(e) {
  for (const t of CAT_ORDER) if ((e.tags || []).includes(t)) return t;
  return 'all';
}
function catColor(tag) {
  if (tag === 'foryou') return FORYOU_TAB.color;
  return (HOME_TABS.find((t) => t.tag === tag) || HOME_TABS[0]).color;
}

function priceHtml(e) {
  if ((e.tags || []).includes('free')) return `<span class="row-price price-free">Free</span>`;
  if (/\$\d/.test(e.cost || '')) {
    return e.ticketUrl
      ? `<a class="row-price price-paid" href="${esc(e.ticketUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(e.cost)} →</a>`
      : `<span class="row-price price-paid">${esc(e.cost)}</span>`;
  }
  if (e.ticketUrl) return `<a class="row-price price-paid" href="${esc(e.ticketUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Buy tickets →</a>`;
  return '';
}

const DOW3 = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
function dowOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}
function shortTime(e) {
  if (e.allDay || !e.startTime) return 'All day';
  return e.startTime.replace(':00 ', ' ');
}

function shortDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
}

function evRowHtml(e, cls = 'ev-row') {
  const cat = catOf(e);
  const whenStyle = cls === 'stage-row'
    ? `background:${catColor(cat)};`
    : `background:${TAG_SOFT[cat]};color:${catColor(cat)};`;
  const meta = [e.venue || e.address, `via ${e.source}`].filter(Boolean).join(' · ');
  return `
    <div class="${cls}" data-id="${esc(e.id)}">
      <span class="row-when${cls === 'stage-row' ? ' stage-when' : ''}" style="${whenStyle}">${DOW3[dowOf(e.date)]} ${shortDate(e.date)}\n${esc(shortTime(e))}</span>
      <div class="row-main">
        <div class="row-title">${esc(e.title)}</div>
        <div class="row-meta">${esc(meta)}</div>
      </div>
      ${priceHtml(e)}
    </div>`;
}

function bindPanelEvents(root) {
  root.querySelectorAll('[data-id]').forEach((el) => {
    el.onclick = (ev) => { if (!ev.target.closest('a,[data-save]')) openEventModal(el.dataset.id); };
  });
  bindSaveButtons(root);
}

// Try each url until one loads; drop your own photos in public/img/ to
// override (mosaic-hero.jpg, mosaic-outdoors.jpg, mosaic-razorbacks.jpg, ...).
function trySrcs(el, srcs) {
  const next = (i) => {
    if (i >= srcs.length || !srcs[i]) return;
    const img = new Image();
    img.onload = () => { el.style.backgroundImage = `url('${srcs[i]}')`; el.textContent = ''; };
    img.onerror = () => next(i + 1);
    img.src = srcs[i];
  };
  next(0);
}

let homeTab = 'all';
let homeCache = null; // upcoming events, reused by mosaic + Everything panel

async function homeData() {
  if (!homeCache) {
    const d = await api('/api/upcoming?days=45');
    mySaves = new Set(d.mySaves || []);
    homeCache = d.events;
  }
  return homeCache;
}

async function renderHome() {
  const tiles = [
    { key: 'outdoors', emoji: '🛶', grad: 'linear-gradient(135deg,#4a6741,#2c4230)', label: '⛰️ Outdoors →', color: '#4a6741' },
    { key: 'razorbacks', emoji: '🐗', grad: 'linear-gradient(135deg,#9d2235,#5c1420)', label: '🐗 Razorbacks →', color: '#9d2235' },
    { key: 'concerts', emoji: '🎸', grad: 'linear-gradient(135deg,#241d33,#d6336c)', label: '🎸 Concerts →', color: '#d6336c' },
    { key: 'family', emoji: '🎡', grad: 'linear-gradient(135deg,#e8590c,#a63c06)', label: '👨‍👩‍👧 Family →', color: '#e8590c' },
  ];
  app.innerHTML = `
    <div class="masthead">
      <h1>Pick a door. The Ozarks are behind all of them.</h1>
      <p>Every event in town and every trail, lake, and river within 20 miles — sorted the way you actually look for them.</p>
    </div>
    <div class="mosaic">
      <div class="mosaic-tile hero">
        <div class="mosaic-img" id="mos-hero" style="background:linear-gradient(135deg,#3f5c40,#26231e)">🌄</div>
        <button class="mosaic-btn" data-tab="all">Everything this week →</button>
      </div>
      ${tiles.map((t) => `
        <div class="mosaic-tile">
          <div class="mosaic-img" id="mos-${t.key}" style="background:${t.grad}">${t.emoji}</div>
          <button class="mosaic-btn" data-tab="${t.key}" style="background:${t.color}">${t.label}</button>
        </div>`).join('')}
    </div>
    <div class="pill-row" id="pillRow">
      ${homeTabs().map((t) => `<button class="pill" data-tab="${t.tag}">${t.label}</button>`).join('')}
    </div>
    <div class="panel-wrap" id="panelWrap"><div class="loading">Loading what's happening…</div></div>`;

  app.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => loadHomeTab(b.dataset.tab); });
  loadHomeTab(homeTab);

  // Fill mosaic tiles: your photos in /img/ win; otherwise live event photos.
  homeData().then((events) => {
    const photoFor = (tag) => events.find((e) => (e.tags || []).includes(tag) && e.photoUrl)?.photoUrl;
    // Hero prefers real photography (Meetup/Eventbrite) over campus marketing art.
    const heroPick =
      events.find((e) => e.photoUrl && (e.source === 'Meetup' || e.source === 'Eventbrite') && !(e.tags || []).includes('razorbacks'))?.photoUrl
      || events.find((e) => e.photoUrl && !(e.tags || []).includes('razorbacks'))?.photoUrl;
    trySrcs(document.getElementById('mos-hero'), ['/img/mosaic-hero.jpg', heroPick]);
    for (const t of tiles) {
      trySrcs(document.getElementById(`mos-${t.key}`), [`/img/mosaic-${t.key}.jpg`, photoFor(t.key)]);
    }
  }).catch(() => {});
}

function setActivePill(tag) {
  document.querySelectorAll('#pillRow .pill').forEach((p) => {
    const active = p.dataset.tab === tag;
    p.classList.toggle('active', active);
    p.style.background = active ? catColor(tag) : 'transparent';
  });
}

async function loadHomeTab(tag) {
  homeTab = tag;
  setActivePill(tag);
  const wrap = document.getElementById('panelWrap');
  wrap.innerHTML = `<div class="loading">Loading…</div>`;
  try {
    if (tag === 'all') await panelEverything(wrap);
    else if (tag === 'foryou') await panelForYou(wrap);
    else if (tag === 'razorbacks') await panelRazorbacks(wrap);
    else if (tag === 'outdoors') await panelOutdoors(wrap);
    else if (tag === 'concerts') await panelConcerts(wrap);
    else await panelGeneric(wrap, tag);
  } catch (e) { toast(e.message); }
}

// --- For You: curated by the taste quiz
async function panelForYou(wrap) {
  const data = await api('/api/upcoming?tag=foryou');
  mySaves = new Set(data.mySaves || []);

  if (data.needsPrefs) {
    wrap.innerHTML = `
      <div class="panel-inner">
        <div class="foryou-cta">
          <h2>✨ A feed that knows what you're into</h2>
          <p>Answer three quick questions — what you love doing, what sounds delicious, and your
          perfect night out — and this tab becomes your personal ${esc(curCity)} lineup.
          Totally optional, takes about 20 seconds, editable anytime.</p>
          <button class="btn btn-primary btn-lg" id="startQuiz">Answer 3 quick questions</button>
        </div>
      </div>`;
    document.getElementById('startQuiz').onclick = () => openTasteQuiz();
    return;
  }

  const byDate = {};
  for (const e of data.events) (byDate[e.date] ??= []).push(e);
  wrap.innerHTML = `
    <div class="panel-inner">
      <div class="panel-head">
        <h2 style="color:${FORYOU_TAB.color}">✨ For You in ${esc(curCity)}</h2>
        <button class="btn btn-ghost" id="editTastes" style="border-radius:999px">Edit my tastes</button>
      </div>
      <p class="gen-sub">Curated from your quiz answers over the next month — the stars you save teach us nothing yet, but the quiz does. Update it whenever your mood changes.</p>
      ${data.events.length ? Object.entries(byDate).map(([date, evs]) => `
        <h3 class="list-date"><a href="#/day/${date}">${fmtDateLong(date)}</a></h3>
        <div class="row-list" style="margin-bottom:16px">${evs.map((e) => evRowHtml(e)).join('')}</div>`).join('')
      : `<div class="empty-day"><h3>Nothing matching your tastes in the next month</h3><p>Try adding a few more interests — or browse Everything.</p></div>`}
    </div>`;
  document.getElementById('editTastes').onclick = async () => {
    try {
      const { interests } = await api('/api/prefs');
      openTasteQuiz(interests || []);
    } catch (e) { toast(e.message); }
  };
  bindPanelEvents(wrap);
}

// --- Everything: "This weekend" photo cards + "Also this week" rows
async function panelEverything(wrap) {
  const events = await homeData();
  const today = todayStr();
  const dow = dowOf(today);
  const sat = shiftDate(today, (6 - dow + 7) % 7);
  const weekend = [shiftDate(sat, -1), sat, shiftDate(sat, 1)].filter((d) => d >= today);
  const wkEvents = events.filter((e) => weekend.includes(e.date));
  const desky = /webinar|dissertation|deadline|defense|application|registration/i;
  const score = (e) => (e.photoUrl ? 2 : 0) + (desky.test(e.title) ? -3 : 0) + (e.allDay ? -1 : 0) + ((e.tags || []).length ? 1 : 0);
  const featured = [...wkEvents].sort((a, b) => score(b) - score(a)).slice(0, 3);
  const featuredIds = new Set(featured.map((e) => e.id));
  const week = events.filter((e) => !featuredIds.has(e.id) && e.date <= shiftDate(today, 7)).slice(0, 8);

  wrap.innerHTML = `
    <div class="panel-inner">
      <div class="quick-dates">
        <span class="quick-label">Jump to:</span>
        <a class="quick-chip" href="#/day/${today}">Today</a>
        <a class="quick-chip" href="#/day/${shiftDate(today, 1)}">Tomorrow</a>
        <a class="quick-chip" href="#/day/${sat}">This weekend</a>
        <a class="quick-chip" href="#/month/${today.slice(0, 7)}">Full calendar</a>
        <span class="quick-count">Showing ${events.length} events over the next two weeks in ${esc(curCity)}</span>
      </div>
      <div class="panel-head">
        <h2>This weekend</h2>
        <a href="#/day/${sat}">See all of Sat &amp; Sun →</a>
      </div>
      ${featured.length ? `<div class="wk-grid">
        ${featured.map((e) => {
          const cat = catOf(e);
          return `
          <article class="wk-card" data-id="${esc(e.id)}">
            <div class="wk-photo" ${e.photoUrl ? `style="background-image:url('${esc(e.photoUrl)}')"` : ''}>${e.photoUrl ? '' : '🗓'}</div>
            <div class="wk-body">
              <div class="wk-pills">
                <span class="wk-when" style="background:${TAG_SOFT[cat]};color:${catColor(cat)}">${DOW3[dowOf(e.date)].slice(0, 3)} · ${esc(shortTime(e))}</span>
                ${priceHtml(e).replace('row-price', 'wk-price')}
              </div>
              <h3 class="wk-title">${esc(e.title)}</h3>
              <p class="wk-meta">${esc([e.venue || e.address, (e.description || '').slice(0, 60)].filter(Boolean).join(' · '))}</p>
            </div>
          </article>`;
        }).join('')}
      </div>` : `<div class="empty-day"><h3>Quiet weekend so far</h3><p>Check back — feeds refresh every 30 minutes.</p></div>`}
      <h2 style="margin:30px 0 14px">Also this week</h2>
      <div class="row-list">${week.map((e) => evRowHtml(e)).join('') || '<p class="loading">Nothing else this week yet.</p>'}</div>
    </div>`;
  bindPanelEvents(wrap);
}

// --- Razorbacks: next-game banner + sport pills + schedule table
let hogsSport = 'All sports';
async function panelRazorbacks(wrap) {
  const { events, mySaves: saves } = await api('/api/upcoming?tag=razorbacks');
  mySaves = new Set(saves || []);
  const sports = ['All sports', ...new Set(events.map((e) => e.types[1]).filter(Boolean))];
  if (!sports.includes(hogsSport)) hogsSport = 'All sports';
  const next = events.find((e) => e.ticketUrl) || events[0];
  const filtered = hogsSport === 'All sports' ? events : events.filter((e) => e.types[1] === hogsSport);

  const fmtShort = (d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(y, m - 1, dd).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  };

  wrap.innerHTML = `
    <div class="hogs-band"><div class="panel-inner">
      ${next ? `
      <div class="hogs-banner">
        <div>
          <p class="kicker">Next home game</p>
          <h2>${esc(next.title.replace('Razorback ', ''))}</h2>
          <p>${fmtShort(next.date)} · ${esc(shortTime(next))} · ${esc(next.venue)}</p>
        </div>
        <a class="btn-tickets" href="${esc(next.ticketUrl || next.url)}" target="_blank" rel="noopener">Get tickets →</a>
      </div>` : ''}
      <div class="sport-pills">
        ${sports.map((s) => `<button class="sport-pill${s === hogsSport ? ' active' : ''}" data-sport="${esc(s)}">${esc(s)}</button>`).join('')}
      </div>
      ${filtered.length ? `
      <div class="sched-scroll"><div class="sched-table">
        <div class="sched-row head"><span>Date</span><span>Sport</span><span>Matchup</span><span>Venue</span><span>Time</span><span></span></div>
        ${filtered.slice(0, 25).map((e) => `
          <div class="sched-row" data-id="${esc(e.id)}">
            <strong>${fmtShort(e.date)}</strong>
            <span class="sport-chip">${esc(e.types[1] || 'Razorbacks')}</span>
            <span>${esc(e.title.replace(/^Razorback [^:]*(?: vs |: )/, e.title.includes(' vs ') ? 'vs ' : ''))}</span>
            <span class="sched-venue">${esc(e.venue.replace('Donald W. Reynolds ', ''))}</span>
            <span class="sched-time">${e.allDay ? 'TBA' : esc(e.startTime)}</span>
            ${e.ticketUrl ? `<a class="sched-tix" href="${esc(e.ticketUrl)}" target="_blank" rel="noopener">Tickets →</a>` : '<span></span>'}
          </div>`).join('')}
      </div></div>` : `<div class="empty-day"><h3>No home events posted yet</h3><p>Schedules land here the moment ArkansasRazorbacks.com publishes them.</p></div>`}
      <p class="hogs-note">Every home game and meet in Fayetteville — men's and women's — pulled live from Arkansas Razorbacks Athletics.</p>
    </div></div>`;
  wrap.querySelectorAll('.sport-pill').forEach((b) => {
    b.onclick = () => { hogsSport = b.dataset.sport; panelRazorbacks(wrap); };
  });
  bindPanelEvents(wrap);
}

// --- Outdoors: places within 20 miles + real outdoor events
const OUTDOOR_PLACES = [
  { name: 'Lake Fayetteville', dist: '2 mi', emoji: '🛶', desc: 'Kayak & canoe rentals and a 5.5-mile loop trail around the water' },
  { name: 'Kessler Mountain', dist: '4 mi', emoji: '🚵', desc: '10+ miles of singletrack and hiking loops on the city’s south side' },
  { name: "Devil's Den State Park", dist: '18 mi', emoji: '🥾', desc: 'Crevices, waterfalls, CCC-era trails and camping in the Boston Mountains' },
  { name: 'Razorback Greenway', dist: 'In town', emoji: '🚴', desc: '40 paved miles from Fayetteville to Bella Vista — ride as far as you like' },
  { name: 'West Fork, White River', dist: '9 mi', emoji: '🎣', desc: 'Lazy floats and smallmouth fishing on the river that starts the White' },
  { name: 'Beaver Lake', dist: '15 mi', emoji: '⛺', desc: 'Clear-water kayaking, swimming coves & camping at Hickory Creek' },
];
async function panelOutdoors(wrap) {
  const { events, mySaves: saves } = await api('/api/upcoming?tag=outdoors');
  mySaves = new Set(saves || []);
  wrap.innerHTML = `
    <div class="out-band"><div class="panel-inner">
      <div class="panel-head">
        <h2>Outdoors — within 20 miles of the square</h2>
        <span class="out-legend">🥾 Hike · 🚵 Bike · ⛺ Camp · 🛶 Paddle · 🎣 Fish</span>
      </div>
      <div class="out-grid">
        ${OUTDOOR_PLACES.map((p, i) => `
          <a class="out-card" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ', Fayetteville AR area')}" target="_blank" rel="noopener">
            <div class="out-photo" id="out-photo-${i}" style="background:linear-gradient(135deg,#8a9a6b,#4a6741)">${p.emoji}</div>
            <div class="out-body">
              <div class="out-top"><h3>${esc(p.name)}</h3><span class="out-dist">${p.dist}</span></div>
              <p class="out-desc">${esc(p.desc)}</p>
            </div>
          </a>`).join('')}
      </div>
      <p class="out-more">Also close by:
        <a href="https://www.google.com/maps/search/?api=1&query=Mount%20Sequoyah%20Woods%20Fayetteville%20AR" target="_blank" rel="noopener">Mount Sequoyah Woods</a> (1 mi) ·
        <a href="https://www.google.com/maps/search/?api=1&query=Centennial%20Park%20Fayetteville%20AR" target="_blank" rel="noopener">Centennial Park MTB trails</a> (4 mi) ·
        <a href="https://www.google.com/maps/search/?api=1&query=Lake%20Wilson%20Fayetteville%20AR" target="_blank" rel="noopener">Lake Wilson</a> (7 mi)</p>
      <h3 class="out-events-head">Group outings &amp; outdoor events</h3>
      <div class="row-list">${events.slice(0, 8).map((e) => evRowHtml(e)).join('') || '<p class="out-more">No group outings posted right now — the trails don’t mind.</p>'}</div>
    </div></div>`;
  OUTDOOR_PLACES.forEach((p, i) => {
    trySrcs(document.getElementById(`out-photo-${i}`), [`/img/place-${p.name.toLowerCase().replace(/\W+/g, '-')}.jpg`]);
  });
  bindPanelEvents(wrap);
}

// --- Concerts: dark stage panel
async function panelConcerts(wrap) {
  const { events, mySaves: saves } = await api('/api/upcoming?tag=concerts');
  mySaves = new Set(saves || []);
  const NEON = ['#ff5c8a', '#c084fc', '#22d3ee'];
  wrap.innerHTML = `
    <div class="stage-band"><div class="panel-inner">
      <h2>On stage this week</h2>
      <div class="row-list">
        ${events.slice(0, 10).map((e, i) => evRowHtml(e, 'stage-row').replace(/style="background:[^"]*"/, `style="background:${NEON[i % 3]}"`)).join('')
          || '<p style="color:rgba(255,255,255,.65)">Nothing on the marquee yet — check back after the next feed refresh.</p>'}
      </div>
    </div></div>`;
  bindPanelEvents(wrap);
}

// --- Generic tinted panels: Tickets / Free / Family
const GENERIC_PANELS = {
  tickets: { accent: '#8a6d0f', bg: '#fbf4dc', title: 'Buy Tickets', sub: 'On sale now — the shows and games worth planning ahead for.' },
  free: { accent: '#2e7d4f', bg: '#e9f2ec', title: 'Free Attendance', sub: 'Zero dollars, full days — the best of Fayetteville costs nothing.' },
  family: { accent: '#e8590c', bg: '#fdeee2', title: 'Family Friendly', sub: 'For the crew — little legs, strollers, and grandparents welcome.' },
};
async function panelGeneric(wrap, tag) {
  const cfg = GENERIC_PANELS[tag];
  const { events, mySaves: saves } = await api(`/api/upcoming?tag=${tag}`);
  mySaves = new Set(saves || []);
  const fmtShort = (d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(y, m - 1, dd).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  };
  wrap.innerHTML = `
    <div class="panel-inner">
      <div class="gen-panel" style="background:${cfg.bg}">
        <h2 style="color:${cfg.accent}">${cfg.title}</h2>
        <p class="gen-sub">${cfg.sub}</p>
        ${events.length ? `<div class="gen-grid">
          ${events.slice(0, 9).map((e) => `
            <div class="gen-card" data-id="${esc(e.id)}">
              <strong class="gen-title">${esc(e.title)}</strong>
              <span class="gen-meta">${esc([`${fmtShort(e.date)}${e.allDay ? '' : ` ${shortTime(e)}`}`, e.venue || e.address].filter(Boolean).join(' · '))}</span>
              ${e.ticketUrl && !(e.tags || []).includes('free')
                ? `<a class="gen-price" style="color:${cfg.accent}" href="${esc(e.ticketUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${/\$\d/.test(e.cost || '') ? `Buy tickets · ${esc(e.cost)}` : 'Buy tickets'} →</a>`
                : `<span class="gen-price" style="color:${cfg.accent}">${(e.tags || []).includes('free') ? 'Free' : esc(e.cost || 'See event site')}</span>`}
            </div>`).join('')}
        </div>` : `<div class="empty-day"><h3>Nothing here yet</h3><p>Feeds refresh every 30 minutes.</p></div>`}
      </div>
    </div>`;
  bindPanelEvents(wrap);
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

const mylistState = { month: null, sel: null, events: null };

async function renderMyList() {
  if (!me) {
    app.innerHTML = `
      <div class="empty-day" style="margin-top:34px">
        <h3>Your list lives behind a sign-in</h3>
        <p>Create a free account to save events you want to attend and find them again here.</p>
        <p><button class="btn btn-primary btn-lg" id="listSignIn">Sign in / Create account</button></p>
      </div>`;
    document.getElementById('listSignIn').onclick = openAuthModal;
    return;
  }
  app.innerHTML = `<div class="loading">Loading your list…</div>`;
  try { ({ events: mylistState.events } = await api('/api/saves')); }
  catch (e) { toast(e.message); return; }
  mySaves = new Set(mylistState.events.map((e) => e.id));
  if (!mylistState.month) mylistState.month = todayStr().slice(0, 7);
  drawMyList();
}

function drawMyList() {
  const events = mylistState.events;
  const today = todayStr();
  const month = mylistState.month;
  const sel = mylistState.sel;
  const upcoming = events.filter((e) => e.date >= today);
  const past = events.filter((e) => e.date < today);
  const inMonth = events.filter((e) => e.date.startsWith(month));
  const savedDays = new Set(inMonth.map((e) => Number(e.date.slice(8))));

  const [y, mo] = month.split('-').map(Number);
  const first = new Date(y, mo - 1, 1);
  const daysInMonth = new Date(y, mo, 0).getDate();
  const monthName = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const prev = `${mo === 1 ? y - 1 : y}-${String(mo === 1 ? 12 : mo - 1).padStart(2, '0')}`;
  const next = `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}`;

  let cells = '';
  for (let i = 0; i < first.getDay(); i++) cells += `<span class="minical-day empty"></span>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${month}-${String(d).padStart(2, '0')}`;
    const starred = savedDays.has(d);
    const classes = ['minical-day',
      starred ? 'starred' : '',
      dateStr === today ? 'today' : '',
      sel === dateStr ? 'selected' : ''].filter(Boolean).join(' ');
    cells += `<button class="${classes}" ${starred ? `data-day="${dateStr}"` : 'disabled'} style="${starred ? '' : 'border-color:var(--line-soft)'}">
      <span class="n">${d}</span><span class="star">${starred ? '★' : ''}</span></button>`;
  }

  const legendByDate = {};
  for (const e of inMonth) (legendByDate[e.date] ??= []).push(e);
  const legend = Object.entries(legendByDate).map(([date, evs]) => `
    <button class="legend-row${sel === date ? ' selected' : ''}" data-day="${date}">
      <span class="lg-star">★</span>
      <span class="lg-date">${first.toLocaleDateString('en-US', { month: 'short' })} ${Number(date.slice(8))}</span>
      <span class="lg-txt">${esc(evs[0].title.slice(0, 34))}${evs.length > 1 ? ` · +${evs.length - 1} more` : ''}</span>
    </button>`).join('');

  const savedRow = (e) => `
    <div class="saved-row${sel === e.date ? ' selected' : ''}" data-id="${esc(e.id)}" data-date="${e.date}" style="border-left-color:${catColor(catOf(e))}">
      <span class="saved-label">${new Date(...e.date.split('-').map((n, i) => i === 1 ? n - 1 : Number(n))).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
      <div class="saved-main">
        <strong class="saved-title">${esc(e.title)}</strong>
        <div class="saved-desc">${esc([e.venue || e.address, `via ${e.source}`].filter(Boolean).join(' · '))}</div>
      </div>
      <span class="saved-time">${e.allDay ? 'All day' : esc(e.startTime || '')}</span>
      ${saveButtonHtml(e.id)}
    </div>`;

  app.innerHTML = `
    <div class="mylist-head">
      <div>
        <h1>★ My List</h1>
        <p class="sub">${inMonth.length ? `${inMonth.length} event${inMonth.length > 1 ? 's' : ''} saved this month — starred days on the calendar, details on the right.` : upcoming.length ? `${upcoming.length} upcoming save${upcoming.length > 1 ? 's' : ''} — flip months to find their stars.` : 'Nothing saved yet — hit ☆ Save on any event.'}</p>
      </div>
      <button class="btn btn-ghost" id="backHome" style="border-radius:999px">← Back to browsing</button>
    </div>
    <div class="mylist-grid">
      <div class="minical">
        <div class="minical-head">
          <button class="minical-nav" id="mcPrev" aria-label="Previous month">‹</button>
          <strong>${monthName}</strong>
          <button class="minical-nav" id="mcNext" aria-label="Next month">›</button>
        </div>
        <div class="minical-dow">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="minical-days">${cells}</div>
        ${legend ? `<div class="minical-legend">${legend}</div>` : ''}
      </div>
      <div class="saved-col">
        ${upcoming.map(savedRow).join('') || `<div class="empty-day"><h3>No upcoming saves</h3><p>Browse the front page and star what looks good.</p></div>`}
        ${past.length ? `<h2 class="saved-past-head">Past events you saved</h2>${past.map(savedRow).join('')}` : ''}
        <p class="mylist-hint">Tap a starred day on the calendar to highlight it here. Past saves stay on your list for reference.</p>
      </div>
    </div>`;

  document.getElementById('backHome').onclick = () => navigate('#/');
  document.getElementById('mcPrev').onclick = () => { mylistState.month = prev; mylistState.sel = null; drawMyList(); };
  document.getElementById('mcNext').onclick = () => { mylistState.month = next; mylistState.sel = null; drawMyList(); };
  app.querySelectorAll('[data-day]').forEach((b) => {
    b.onclick = () => {
      mylistState.sel = mylistState.sel === b.dataset.day ? null : b.dataset.day;
      drawMyList();
      const hit = app.querySelector(`.saved-row[data-date="${mylistState.sel}"]`);
      if (hit) hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
  });
  app.querySelectorAll('.saved-row').forEach((row) => {
    row.onclick = (ev) => { if (!ev.target.closest('[data-save]')) openEventModal(row.dataset.id); };
  });
  app.querySelectorAll('[data-save]').forEach((b) => {
    b.onclick = async (ev) => {
      ev.stopPropagation();
      await toggleSave(b.dataset.save, b);
      mylistState.events = mylistState.events.filter((e) => mySaves.has(e.id));
      drawMyList();
    };
  });
}

// ---------- event detail modal ----------

function closeModal() { modalRoot.innerHTML = ''; }

function modalShell(inner) {
  modalRoot.innerHTML = `
    <div class="modal-overlay" id="overlay">
      <div class="modal">
        <button class="modal-close" id="modalClose" aria-label="Close">✕</button>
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
        <a class="btn btn-ghost btn-lg" href="/api/event/${encodeURIComponent(ev.id)}/ics" download style="text-decoration:none" title="Downloads an .ics file for Apple/Google/Outlook calendars">📅 Add to calendar</a>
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
      ${mode === 'register' ? `
      <label class="quiz-optin">
        <input type="checkbox" id="authQuizOpt" />
        <span>✨ <strong>Curate my feed</strong> — ask me 3 quick questions about what I like to do,
        eat, and my perfect night out. <em>Optional — it only helps us tailor your experience.</em></span>
      </label>` : ''}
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
        const wantsQuiz = mode === 'register' && document.getElementById('authQuizOpt')?.checked;
        const r = await api(`/api/auth/${mode === 'register' ? 'register' : 'login'}`, { method: 'POST', body });
        me = r.user;
        homeCache = null;
        updateAuthUi();
        closeModal();
        route(); // re-fetch current page with the session (saved states etc.)
        toast(`Welcome${mode === 'register' ? '' : ' back'}, ${me.name}!`);
        if (wantsQuiz) setTimeout(() => openTasteQuiz(), 400);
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
  const area = document.getElementById('authArea');
  if (me) {
    const first = esc(me.name.split(' ')[0]);
    area.innerHTML = `
      <span class="avatar-wrap" id="avatarWrap" title="Signed in as ${esc(me.name)} — click to sign out">
        <span class="avatar">${esc(me.name[0].toUpperCase())}</span>
        <span class="avatar-name">${first}</span>
      </span>`;
    document.getElementById('avatarWrap').onclick = async () => {
      await api('/api/auth/logout', { method: 'POST' });
      me = null;
      mySaves = new Set();
      homeCache = null;
      updateAuthUi();
      route();
      toast('Signed out.');
    };
  } else {
    area.innerHTML = `<button class="btn btn-primary" id="authBtn">Sign in</button>`;
    document.getElementById('authBtn').onclick = openAuthModal;
  }
}

// ---------- header search ----------

let searchData = null;
let searchTimer = null;

async function ensureSearchData() {
  if (!searchData) searchData = (await api('/api/upcoming?days=180&limit=500')).events;
  return searchData;
}

function hideSearchPop() { document.getElementById('searchPop').hidden = true; }

async function runSearch(q) {
  const pop = document.getElementById('searchPop');
  let events;
  try { events = await ensureSearchData(); } catch { return; }
  const needle = q.toLowerCase();
  const hits = events.filter((e) =>
    `${e.title} ${e.venue} ${e.types.join(' ')} ${e.description}`.toLowerCase().includes(needle)).slice(0, 8);
  pop.hidden = false;
  pop.innerHTML = hits.length ? hits.map((e) => {
    const [y, m, d] = e.date.split('-').map(Number);
    const label = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `
      <div class="search-hit" data-id="${esc(e.id)}">
        <span class="sh-date">${label}<br>${esc(shortTime(e)).replace(' ', '&nbsp;')}</span>
        <div><div class="sh-title">${esc(e.title)}</div><div class="sh-meta">${esc([e.venue || e.address, e.source].filter(Boolean).join(' · '))}</div></div>
      </div>`;
  }).join('') : `<div class="search-empty">Nothing matching "${esc(q)}" in the next 6 months — try the calendar for further out.</div>`;
  pop.querySelectorAll('.search-hit').forEach((h) => {
    h.onclick = () => { hideSearchPop(); openEventModal(h.dataset.id); };
  });
}

// ---------- header controls & boot ----------

document.getElementById('todayBtn').onclick = () => navigate(`#/day/${todayStr()}`);
document.getElementById('calBtn').onclick = () => navigate(`#/month/${todayStr().slice(0, 7)}`);
document.getElementById('myListBtn').onclick = () => navigate('#/mylist');
document.querySelectorAll('.city-tab').forEach((b) => { b.onclick = () => setCity(b.dataset.city); });
drawCityBar();

const searchInput = document.getElementById('headerSearch');
searchInput.oninput = () => {
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (q.length < 2) { hideSearchPop(); return; }
  searchTimer = setTimeout(() => runSearch(q), 200);
};
searchInput.onkeydown = (e) => { if (e.key === 'Escape') { hideSearchPop(); searchInput.blur(); } };
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-wrap')) hideSearchPop();
});

(async function boot() {
  try { ({ user: me } = await api('/api/auth/me')); } catch { /* not signed in */ }
  updateAuthUi();
  route();
})();
