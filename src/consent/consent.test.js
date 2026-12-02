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
