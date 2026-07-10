// Taste quiz → curated "For You" feed.
// Each interest key has a matcher; an event's score for a user is how many
// of their interests it matches. The quiz options live in the frontend and
// map onto these keys.
import { computeTags } from './tags.js';

const has = (e, t) => (e.types || []).includes(t);
const txt = (e) => `${e.title} ${e.venue || ''}`;

export const INTERESTS = {
  live_music: (e, tags) => tags.includes('concerts') || has(e, 'Live Music'),
  razorbacks: (e, tags) => tags.includes('razorbacks'),
  outdoors: (e, tags) => tags.includes('outdoors'),
  games: (e) => has(e, 'Games & Trivia') || /trivia|game night|board game|chess|poker|\bd&d\b/i.test(e.title),
  arts: (e) => has(e, 'Arts & Culture') || /theat|gallery|\bart\b|museum|poetry|film|improv/i.test(e.title),
  classes: (e) => has(e, 'Classes & Workshops') || has(e, 'Business'),
  family: (e, tags) => tags.includes('family'),
  festivals: (e) => has(e, 'Festivals') || /festival|farmers.? market|\bfair\b|parade/i.test(e.title),
  nightlife: (e) => has(e, 'Nightlife') || /bar crawl|karaoke|late night|\bclub\b|comedy/i.test(e.title),
  community: (e) => has(e, 'Community') || has(e, 'Groups & Meetups') || has(e, 'City & Government'),
  food_markets: (e) => /food truck|farmers|market|taco|food fest/i.test(e.title) || has(e, 'Food & Drink'),
  beer: (e) => /brew|beer|taproom|cider|biergarten/i.test(txt(e)),
  coffee: (e) => /coffee|caf[eé]/i.test(txt(e)),
  cocktails: (e) => /wine|cocktail|mixology|speakeasy|happy hour/i.test(txt(e)),
  foodie: (e) => has(e, 'Food & Drink') || /dinner|tasting|chef|pop.?up|brunch/i.test(e.title),
};

export const INTEREST_KEYS = Object.keys(INTERESTS);

export function scoreEvent(e, interestKeys) {
  const tags = e.tags || computeTags(e);
  let score = 0;
  for (const k of interestKeys) {
    const m = INTERESTS[k];
    if (m && m(e, tags)) score += 1;
  }
  return score;
}
