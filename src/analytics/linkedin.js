/**
 * LinkedIn Insight Tag (partner 11371193) — Yemi, Nov 20: on the website,
 * the landing page, the quiz questions and the results page.
 *
 * Was inline in index.html; moved here (Dec 2) so it only loads once the
 * cookie banner allows it (src/consent/consent.js). Same snippet LinkedIn
 * gives, just run on demand.
 */
const PARTNER_ID = '11371193';

export function initLinkedIn() {
  if (typeof window === 'undefined' || window._nomadsLinkedInLoaded) return;
  window._nomadsLinkedInLoaded = true;
  window._linkedin_partner_id = PARTNER_ID;
  window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
  window._linkedin_data_partner_ids.push(PARTNER_ID);
  if (!window.lintrk) {
    window.lintrk = function (a, b) {
      window.lintrk.q.push([a, b]);
    };
    window.lintrk.q = [];
  }
  const b = document.createElement('script');
  b.type = 'text/javascript';
  b.async = true;
  b.src = 'https://snap.licdn.com/li.lms-analytics/insight.min.js';
  document.head.appendChild(b);
}
