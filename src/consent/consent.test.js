/**
 * Cookie consent — run with:  node --test src/consent/consent.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isConsentCountry, timeZoneNeedsConsent, consentCookieString, readChoice, lookupRegion,
} from './consent.js';
import geo from '../../api/geo.js';

test('EU, EEA, UK and Swiss visitors are asked; US, Pakistan, India are not', () => {
  for (const c of ['DE', 'fr', 'IE', 'NO', 'IS', 'LI', 'GB', 'CH', 'JE']) assert.equal(isConsentCountry(c), true, c);
  for (const c of ['US', 'PK', 'IN', 'CA', 'AU', '', null, 'XX']) assert.equal(isConsentCountry(c), false, String(c));
});

test('time-zone fallback', () => {
  assert.equal(timeZoneNeedsConsent('Europe/London'), true);
  assert.equal(timeZoneNeedsConsent('Atlantic/Canary'), true);
  assert.equal(timeZoneNeedsConsent('America/New_York'), false);
  assert.equal(timeZoneNeedsConsent('Asia/Karachi'), false);
  assert.equal(timeZoneNeedsConsent(undefined), false);
});

test('choice cookie is shared across nomadsmarketing.co on our domain only', () => {
  const live = consentCookieString('granted', { hostname: 'diagnostic.nomadsmarketing.co', protocol: 'https:' });
  assert.match(live, /^nomads_consent=granted; /);
  assert.match(live, /domain=\.nomadsmarketing\.co/);
  assert.match(live, /Secure/);
  assert.match(live, /max-age=15552000/);
  const vercel = consentCookieString('denied', { hostname: 'nomads-quiz.vercel.app', protocol: 'https:' });
  assert.match(vercel, /^nomads_consent=denied; /);
  assert.doesNotMatch(vercel, /domain=/);
  assert.match(consentCookieString('anything', { hostname: 'localhost', protocol: 'http:' }), /=denied/);
});

test('reads the choice back', () => {
  assert.equal(readChoice('a=1; nomads_consent=granted; b=2'), 'granted');
  assert.equal(readChoice('nomads_consent=denied'), 'denied');
  assert.equal(readChoice('nomads_consent=maybe'), null);
  assert.equal(readChoice('x_nomads_consent=granted'), null);
  assert.equal(readChoice(''), null);
});

test('region lookup: API answer wins, else the time zone', async () => {
  const ok = (body) => async () => ({ ok: true, json: async () => body });
  assert.equal(await lookupRegion({ fetchImpl: ok({ country: 'DE', consentRequired: true }), timeZone: 'America/New_York' }), true);
  assert.equal(await lookupRegion({ fetchImpl: ok({ country: 'US', consentRequired: false }), timeZone: 'Europe/Paris' }), false);
  // local dev / no country header → time zone
  assert.equal(await lookupRegion({ fetchImpl: ok({ country: null, consentRequired: false }), timeZone: 'Europe/Paris' }), true);
  assert.equal(await lookupRegion({ fetchImpl: async () => ({ ok: false }), timeZone: 'Europe/Berlin' }), true);
  assert.equal(await lookupRegion({ fetchImpl: async () => { throw new Error('offline'); }, timeZone: 'Asia/Karachi' }), false);
  const slow = () => new Promise((r) => setTimeout(() => r({ ok: true, json: async () => ({ country: 'US', consentRequired: false }) }), 200));
  assert.equal(await lookupRegion({ fetchImpl: slow, timeZone: 'Europe/Rome', timeoutMs: 20 }), true);
});

test('/api/geo reads the Vercel country header', () => {
  const run = (headers) => {
    const out = {};
    const res = {
      setHeader: (k, v) => { out[k] = v; },
      status(code) { out.code = code; return this; },
      json(body) { out.body = body; },
    };
    geo({ headers }, res);
    return out;
  };
  assert.deepEqual(run({ 'x-vercel-ip-country': 'GB' }).body, { country: 'GB', consentRequired: true });
  assert.deepEqual(run({ 'x-vercel-ip-country': 'US' }).body, { country: 'US', consentRequired: false });
  assert.deepEqual(run({}).body, { country: null, consentRequired: false });
  assert.equal(run({}).code, 200);
  assert.equal(run({})['Cache-Control'], 'private, no-store');
});

// ---- live flow with a fake browser ----
function fakeBrowser(cookie = '') {
  const store = {};
  globalThis.document = { cookie };
  globalThis.window = {
    location: { hostname: 'diagnostic.nomadsmarketing.co', protocol: 'https:', search: '', reload() {} },
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
  };
  return store;
}

test('EU visitor: events wait, Accept loads trackers once and sends them', async () => {
  const c = await import('./consent.js');
  c._resetConsentForTests();
  fakeBrowser();
  let loads = 0;
  const sent = [];
  await c.startConsent({ load: () => loads++, lookup: async () => true });
  assert.deepEqual(c.getConsentSnapshot(), { state: 'pending', needsBanner: true, consentRegion: true });
  c.whenAnalyticsAllowed(() => sent.push('quiz_start'));
  assert.equal(loads, 0);
  assert.deepEqual(sent, []);
  c.setConsent('granted');
  assert.equal(loads, 1);
  assert.deepEqual(sent, ['quiz_start']);
  c.whenAnalyticsAllowed(() => sent.push('question_view'));
  assert.deepEqual(sent, ['quiz_start', 'question_view']);
  c.setConsent('granted');
  assert.equal(loads, 1, 'never loads twice');
});

test('EU visitor: Decline drops waiting events and loads nothing', async () => {
  const c = await import('./consent.js');
  c._resetConsentForTests();
  fakeBrowser();
  let loads = 0;
  const sent = [];
  await c.startConsent({ load: () => loads++, lookup: async () => true });
  c.whenAnalyticsAllowed(() => sent.push('x'));
  c.setConsent('denied');
  c.whenAnalyticsAllowed(() => sent.push('y'));
  assert.equal(loads, 0);
  assert.deepEqual(sent, []);
  assert.match(globalThis.document.cookie, /nomads_consent=denied/);
});

test('outside the EU: trackers load straight away, no banner, region remembered', async () => {
  const c = await import('./consent.js');
  c._resetConsentForTests();
  const store = fakeBrowser();
  let loads = 0;
  await c.startConsent({ load: () => loads++, lookup: async () => false });
  assert.equal(loads, 1);
  assert.deepEqual(c.getConsentSnapshot(), { state: 'granted', needsBanner: false, consentRegion: false });
  assert.equal(store[c.REGION_KEY], 'none');
});

test('a saved choice is honoured without a lookup', async () => {
  const c = await import('./consent.js');
  c._resetConsentForTests();
  fakeBrowser('nomads_consent=granted');
  let loads = 0;
  await c.startConsent({ load: () => loads++, lookup: async () => { throw new Error('should not look up'); } });
  assert.equal(loads, 1);
  assert.equal(c.getConsentSnapshot().consentRegion, true);
});

test('a time-zone guess is not kept for the visit; an IP answer is', async () => {
  const c = await import('./consent.js');
  c._resetConsentForTests();
  let store = fakeBrowser();
  await c.startConsent({ load: () => {}, lookup: async () => ({ ask: false, fromIp: false }) });
  assert.equal(store[c.REGION_KEY], undefined);
  c._resetConsentForTests();
  store = fakeBrowser();
  await c.startConsent({ load: () => {}, lookup: async () => ({ ask: true, fromIp: true }) });
  assert.equal(store[c.REGION_KEY], 'ask');
});

test('lookupRegionDetailed says where the answer came from', async () => {
  const c = await import('./consent.js');
  const ok = (body) => async () => ({ ok: true, json: async () => body });
  assert.deepEqual(await c.lookupRegionDetailed({ fetchImpl: ok({ country: 'FR', consentRequired: true }), timeZone: 'Asia/Karachi' }), { ask: true, fromIp: true });
  assert.deepEqual(await c.lookupRegionDetailed({ fetchImpl: async () => ({ ok: false }), timeZone: 'Europe/Paris' }), { ask: true, fromIp: false });
});

test('withdrawing a yes clears our UTM / popup / dashboard storage', async () => {
  const c = await import('./consent.js');
  const mk = (o) => {
    const data = { ...o };
    return new Proxy(data, { get: (t, k) => (k === 'removeItem' ? (key) => { delete t[key]; } : k === 'data' ? t : t[k]) });
  };
  const win = {
    localStorage: mk({ nomadsUtm: '1', nomadsPopupSource: '1', rpv_session_id: '1', li_adsId: '1', nomadsRpvResults: 'keep' }),
    sessionStorage: mk({ nomadsUtmLatest: '1', _cltk: '1', other: 'keep' }),
  };
  c.clearTrackingStorage(win);
  assert.deepEqual(win.localStorage.data, { nomadsRpvResults: 'keep' });
  assert.deepEqual(win.sessionStorage.data, { other: 'keep' });
});
