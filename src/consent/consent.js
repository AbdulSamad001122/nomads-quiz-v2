/**
 * Cookie consent — EU / EEA / UK / Switzerland visitors only (user's choice,
 * Dec 2 2026). Everyone else is tracked exactly as before, with no banner.
 *
 * Why: EU law (ePrivacy + GDPR) needs a yes before any non-essential cookie
 * or tracker loads. The UK (DUAA, Feb 2026) relaxed this for plain stats, but
 * session recordings (Clarity) and ad tags (LinkedIn) still need a yes there.
 * Switzerland follows the same pattern. Clarity itself has enforced a consent
 * signal for EEA/UK/CH visitors since Oct 31 2025.
 *
 * What is gated (only loads after "Accept" for these visitors):
 *   Google Analytics 4 · Microsoft Clarity · LinkedIn Insight Tag ·
 *   the RPV dashboard copy of events (Supabase) · UTM / popup attribution
 *   kept in localStorage.
 * Not gated: the quiz's own progress/resume storage and the
 * "email given" cookie (they make the quiz work, they don't track).
 *
 * The visitor's choice is one cookie, `nomads_consent` = granted | denied,
 * on .nomadsmarketing.co, so the landing page and the quiz share it.
 * The same copy of this file lives in rpv-landing-v3 — keep them equal.
 *
 * Where is the visitor? /api/geo (Vercel's IP country header). If that call
 * fails or is slow, the browser's time zone decides (Europe/* → ask). The
 * answer is kept for this visit (sessionStorage) so later pages don't wait.
 */

export const CONSENT_COOKIE = 'nomads_consent';
export const CONSENT_MAX_AGE_DAYS = 180;
export const REGION_KEY = 'nomads_consent_region'; // sessionStorage: 'ask' | 'none'
const SITE_DOMAIN = 'nomadsmarketing.co';
const GEO_ENDPOINT = '/api/geo';
const GEO_TIMEOUT_MS = 1500;

// EU 27 + EEA (IS, LI, NO) + UK and its Crown Dependencies + Gibraltar + Switzerland.
export const CONSENT_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'IS', 'LI', 'NO',
  'GB', 'GG', 'JE', 'IM', 'GI',
  'CH',
  // EU outermost regions that have their own ISO codes
  'GF', 'GP', 'MQ', 'RE', 'YT', 'MF', 'AX',
]);

/** True when visitors from this ISO country code must be asked first. */
export function isConsentCountry(code) {
  return CONSENT_COUNTRIES.has(String(code || '').trim().toUpperCase());
}

/** Fallback when the IP lookup isn't available: a European time zone → ask. */
export function timeZoneNeedsConsent(timeZone) {
  const tz = String(timeZone || '');
  if (tz.startsWith('Europe/')) return true;
  return ['Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Reykjavik', 'Atlantic/Faroe'].includes(tz);
}

/** The Set-Cookie / document.cookie string for a choice. */
export function consentCookieString(choice, { hostname, protocol }) {
  const parts = [
    `${CONSENT_COOKIE}=${choice === 'granted' ? 'granted' : 'denied'}`,
    'path=/',
    `max-age=${CONSENT_MAX_AGE_DAYS * 24 * 60 * 60}`,
    'SameSite=Lax',
  ];
  const host = String(hostname || '').toLowerCase();
  if (host === SITE_DOMAIN || host.endsWith('.' + SITE_DOMAIN)) parts.push('domain=.' + SITE_DOMAIN);
  if (protocol === 'https:') parts.push('Secure');
  return parts.join('; ');
}

/** 'granted' | 'denied' | null from a cookie header / document.cookie. */
export function readChoice(cookieText) {
  const m = /(?:^|;\s*)nomads_consent=(granted|denied)(?:;|$)/.exec(String(cookieText || ''));
  return m ? m[1] : null;
}

function safe(fn, fallback = null) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function session() {
  return safe(() => (typeof window !== 'undefined' ? window.sessionStorage : null));
}

/**
 * Asks /api/geo whether this visitor is in a consent country.
 * Resolves true (ask) / false (don't ask). Never rejects.
 */
export async function lookupRegion(options) {
  return (await lookupRegionDetailed(options)).ask;
}

/** Same, plus whether the answer came from the IP (true) or the time zone (false). */
export async function lookupRegionDetailed({
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  timeZone = safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone, ''),
  timeoutMs = GEO_TIMEOUT_MS,
} = {}) {
  const fallback = { ask: timeZoneNeedsConsent(timeZone), fromIp: false };
  if (!fetchImpl) return fallback;
  try {
    const answer = await Promise.race([
      Promise.resolve(fetchImpl(GEO_ENDPOINT, { credentials: 'same-origin' })).then((r) =>
        r && r.ok ? r.json() : null
      ),
      new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (answer && typeof answer.consentRequired === 'boolean' && answer.country) {
      return { ask: answer.consentRequired, fromIp: true };
    }
  } catch {
    /* fall through to the time zone */
  }
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Live state for this page (browser only)                             */
/* ------------------------------------------------------------------ */

// 'pending'      — don't know yet (region lookup running, or waiting for a click)
// 'granted'      — accepted, or a visitor who doesn't need to be asked
// 'denied'       — declined
let state = 'pending';
let needsBanner = false; // true while the banner should be on screen
let consentRegion = false; // true for EU/EEA/UK/CH visitors (shows "Cookie settings")
let queue = []; // work waiting for a yes (events fired before the choice)
const listeners = new Set();
let hooks = { load: () => {}, revoke: () => {} };

function emit() {
  listeners.forEach((fn) => safe(fn));
}

/** Snapshot for the banner UI. */
export function getConsentSnapshot() {
  return { state, needsBanner, consentRegion };
}

export function subscribeConsent(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Synchronous best guess, for code that runs while modules load (UTM
 * capture): true only when we already KNOW tracking is fine.
 */
export function analyticsAllowedNow() {
  if (state === 'granted') return true;
  if (state === 'denied') return false;
  if (typeof document === 'undefined') return false;
  const choice = readChoice(safe(() => document.cookie, ''));
  if (choice) return choice === 'granted';
  return safe(() => session()?.getItem(REGION_KEY), null) === 'none';
}

/**
 * Runs `fn` now if tracking is allowed, later if the visitor accepts,
 * never if they decline. Used for GA events and the dashboard copy.
 */
export function whenAnalyticsAllowed(fn) {
  if (state === 'granted') return void safe(fn);
  if (state === 'denied') return;
  if (queue.length < 200) queue.push(fn);
}

function grant() {
  state = 'granted';
  safe(() => hooks.load());
  const waiting = queue;
  queue = [];
  waiting.forEach((fn) => safe(fn));
  emit();
}

function deny() {
  state = 'denied';
  queue = [];
  emit();
}

function writeChoice(choice) {
  if (typeof document === 'undefined') return;
  safe(() => {
    document.cookie = consentCookieString(choice, window.location);
  });
}

/** Banner buttons. */
export function setConsent(choice) {
  const wasGranted = state === 'granted';
  writeChoice(choice);
  needsBanner = false;
  if (choice === 'granted') {
    if (!wasGranted) grant();
    else emit();
    return;
  }
  if (wasGranted) {
    // Withdrawing a yes: tell the tools, clear their cookies, start clean.
    safe(() => hooks.revoke());
    clearTrackingCookies();
    clearTrackingStorage();
    safe(() => window.location.reload());
    return;
  }
  deny();
}

/** "Cookie settings" link: show the banner again. */
export function openConsentSettings() {
  needsBanner = true;
  emit();
}

/** Deletes the first-party cookies GA4, Clarity and LinkedIn set on our domain. */
export function clearTrackingCookies(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return;
  const names = safe(() => doc.cookie.split(';').map((c) => c.split('=')[0].trim()), []);
  const host = safe(() => window.location.hostname, '');
  const domains = ['', host, '.' + host];
  if (host === SITE_DOMAIN || host.endsWith('.' + SITE_DOMAIN)) domains.push('.' + SITE_DOMAIN);
  for (const name of names) {
    if (!/^(_ga|_gid|_gat|_clck|_clsk|li_|lms_|_gcl)/.test(name)) continue;
    for (const d of domains) {
      safe(() => {
        doc.cookie = `${name}=; path=/; max-age=0${d ? '; domain=' + d : ''}`;
      });
    }
  }
}

// Our own attribution / dashboard storage (UTMs, popup source, dashboard
// session id) plus the trackers' own keys — removed when a yes is withdrawn.
const TRACKING_STORAGE = {
  localStorage: ['nomadsUtm', 'nomadsPopupSource', 'rpv_session_id'],
  sessionStorage: ['nomadsUtmLatest'],
};

export function clearTrackingStorage(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return;
  for (const [area, keys] of Object.entries(TRACKING_STORAGE)) {
    const store = safe(() => win[area]);
    if (!store) continue;
    keys.forEach((k) => safe(() => store.removeItem(k)));
    // the trackers' own browser storage (LinkedIn li_*, Clarity _cl*)
    const own = safe(() => Object.keys(store), []) || [];
    own.filter((k) => /^(li_|_cl)/.test(k)).forEach((k) => safe(() => store.removeItem(k)));
  }
}

/**
 * Starts consent for this page. `load` turns the trackers on (called once,
 * on a yes or for visitors who don't need asking); `revoke` tells loaded
 * trackers a yes was withdrawn.
 */
export function startConsent({ load, revoke = () => {}, lookup = lookupRegionDetailed } = {}) {
  hooks = { load: load || (() => {}), revoke };
  if (typeof window === 'undefined') return Promise.resolve();

  const choice = readChoice(safe(() => document.cookie, ''));
  const cachedRegion = safe(() => session()?.getItem(REGION_KEY), null);

  // A dev-only switch to test both cases locally: ?consent_region=eu | none
  if (import.meta.env && import.meta.env.DEV) {
    const forced = safe(() => new URLSearchParams(window.location.search).get('consent_region'), null);
    if (forced === 'eu' || forced === 'none') {
      return Promise.resolve(apply(forced === 'eu', choice));
    }
  }

  if (cachedRegion === 'ask' || cachedRegion === 'none') {
    return Promise.resolve(apply(cachedRegion === 'ask', choice));
  }
  // Someone who already chose was a consent-region visitor; honour it at once.
  if (choice) return Promise.resolve(apply(true, choice));

  return Promise.resolve(lookup()).then((result) => {
    const { ask, fromIp } = typeof result === 'object' && result ? result : { ask: !!result, fromIp: true };
    // Only a real IP answer is kept for the visit; a time-zone guess (slow or
    // failed lookup) is used for this page only, so the next page asks again.
    if (fromIp) safe(() => session()?.setItem(REGION_KEY, ask ? 'ask' : 'none'));
    apply(ask, choice);
  });
}

function apply(ask, choice) {
  consentRegion = ask;
  if (!ask) return grant();
  if (choice === 'granted') return grant();
  if (choice === 'denied') return deny();
  needsBanner = true;
  emit();
}

/** Test helper: back to a fresh page. */
export function _resetConsentForTests() {
  state = 'pending';
  needsBanner = false;
  consentRegion = false;
  queue = [];
  listeners.clear();
  hooks = { load: () => {}, revoke: () => {} };
}
