# Fayetteville Events

A day-by-day guide to everything happening in and around Fayetteville, Springdale, and
Rogers, AR — for locals, new U of A students, and visiting families alike. Every day of
the month is its own events page, and each city gets its own page via the tabs at the
top of the site.

Day pages organize events into collapsible category bars (Razorbacks, Music &
Nightlife, Family, Outdoors, Games & Social, Campus, City) above a city map where each
located event is a faded grey pin — selecting an event turns its pin red. "Buy tickets"
links go straight to the seller.

## Run it

```
npm install
npm start          # http://localhost:4180
```

## What it does

- **Home landing page** (from the Claude Design handoff "Event discovery front page") —
  masthead ("Pick a door. The Ozarks are behind all of them."), a photo mosaic whose
  tiles jump straight to a category, and centered pills: Everything / Razorbacks /
  Outdoors / Concerts / Buy Tickets / Free / Family. Each category gets its own panel
  design: a weekend-cards + week-list Everything panel, a Razorbacks panel with a
  next-home-game banner and full schedule table, an Outdoors panel with trails and
  lakes within 20 miles, a dark stage-lights Concerts panel, and tinted panels for
  Tickets/Free/Family. Tabs are powered by per-event tags in `lib/tags.js`. Drop your
  own photos in `public/img/` (see the README there) to replace the mosaic fallbacks.
- **Header search** — live search across the next six months of events, plus a My List
  button and signed-in avatar per the design.
- **Calendar-first browsing** — a month grid shows how many events each day has; click
  any day (or use "Jump to a date" in the header) to open that day's events page.
- **Live event data** — events are pulled fresh every 30 minutes from real local sources:
  - Arkansas Razorbacks Athletics (official per-sport schedule pages) — all home games
    and meets in Fayetteville: football, basketball, baseball, softball, soccer,
    volleyball, gymnastics, and track & field, with venue coordinates and ticket links
  - University of Arkansas Calendar (Localist API) — campus + community events, with
    photos, venues, and categories
  - City of Fayetteville official calendar (RSS) — council meetings, city events, holidays
  - Eventbrite Fayetteville (schema.org JSON-LD) — live music, nightlife, markets,
    classes, library programs, and community events; exact times and categories are
    enriched from each event's own page, and duplicates across sources are removed
  - Meetup (public find pages) — small local groups and park events the bigger
    calendars miss: Gulley Park concerts, board-game nights, hiking and writing
    groups; venues and coordinates are enriched from each event's page, and event
    types are classified from titles (Meetup's own categories describe the group,
    not the event)
- **Honest descriptions** — the description shown is the event's own text from the source
  site, never a paraphrase. Every event links directly to its original page.
- **Each event shows** time, date, venue and address (with a map link), event type,
  photo, cost, and the source it came from.
- **Map view** — every day page has a map (Leaflet + OpenStreetMap) with a pin for each
  event that has a location. Pins and event pages offer Walk / Drive / Bus buttons that
  open Google Maps directions from the user's current location with a live ETA.
- **My List** — signed-in users can save events (☆ Save on any card, map popup, or
  event page) and find them again under ★ My List, grouped by date, with past saves
  kept for reference.
- **Taste quiz → For You feed** — at sign-up, an optional checkbox ("Curate my feed")
  offers three quick questions: what you love doing, what sounds delicious, and your
  perfect night out. Answers map to interest keys (`lib/prefs.js`) that score events;
  a ✨ For You tab then shows a personalized month of events. Fully skippable, editable
  anytime from the tab, and never required to sign up. Signed-in users who skipped it
  see a gentle CTA in the For You tab instead.
- **Attendee-only reviews** — anyone can create an account, but you can only review an
  event you checked in at:
  - If the venue's coordinates are known, check-in verifies your phone's location is
    within ~800 m of the venue during the event window → badge: *Location-verified attendee*.
  - Otherwise check-in is only accepted during the event's time window → badge:
    *Checked-in attendee*.
  - One review per person per event; reviews can be updated, not duplicated.

## Architecture

```
server.js                     Express API + static frontend + auth/check-ins/reviews
lib/aggregator.js             Sync loop; a failing source never takes the app down
lib/sources/uark.js           U of A Localist API adapter
lib/sources/cityfayetteville.js  City RSS adapter
lib/db.js                     SQLite (built-in node:sqlite) — events cache, users,
                              sessions, checkins, reviews
public/                       Vanilla JS single-page app
data.sqlite                   Created on first run
```

### Adding a new event source

Create `lib/sources/<name>.js` exporting `sourceName` and `fetchEvents()` returning
normalized events (see `uark.js` for the shape), then add it to the `SOURCES` array in
`lib/aggregator.js`. Candidates for later: Walton Arts Center and TheatreSquared
(both fully JS-rendered — would need a headless browser), Fayetteville Flyer (behind
Cloudflare), Fayetteville Public Library directly (Communico API needs a key; their
events already surface via Eventbrite), Experience Fayetteville (old API retired).

## Roadmap ideas

- More sources (see above) + de-duplication of the same event across sources
- Photo upload as an alternate proof of attendance (ticket stub / event photo)
- Weekly email digest, iCal export, "save to my plans"
- Distance-from-me sorting and a map view
