/**
 * Cookie banner — EU / EEA / UK / Switzerland visitors only (logic in
 * consent.js). Brand look: Deep Purple panel, Montserrat body, Roboto Mono
 * label, and the results page's own buttons (booking pink for Accept, the
 * workshop ice blue for Decline — same size, so saying no is as easy as yes).
 *
 * Copy: placeholder written by us (Dec 2) — to be approved by Yemi/Alefiya.
 * No privacy-policy link yet: there's no policy page to link to.
 */
import { useSyncExternalStore } from 'react';
import { getConsentSnapshot, subscribeConsent, setConsent, openConsentSettings } from './consent.js';
import './cookie-banner.css';

let cached = getConsentSnapshot();
function snapshot() {
  const next = getConsentSnapshot();
  if (
    next.state !== cached.state ||
    next.needsBanner !== cached.needsBanner ||
    next.consentRegion !== cached.consentRegion
  ) {
    cached = next;
  }
  return cached;
}

export default function CookieBanner() {
  const { needsBanner, consentRegion, state } = useSyncExternalStore(subscribeConsent, snapshot, snapshot);

  if (needsBanner) {
    return (
      <section className="ckb" role="region" aria-label="Cookie choices">
        <div className="ckb__inner">
          <div className="ckb__text">
            <p className="ckb__label">Cookies</p>
            <p className="ckb__body">
              We&rsquo;d like to use cookies to see how visitors use this site (Google Analytics and
              Microsoft Clarity session recordings) and to measure our LinkedIn ads. They stay off
              unless you accept. You can change your mind any time with &ldquo;Cookie settings&rdquo;.
            </p>
          </div>
          <div className="ckb__btns">
            <button type="button" className="ckb__btn ckb__btn--accept" onClick={() => setConsent('granted')}>
              Accept
            </button>
            <button type="button" className="ckb__btn ckb__btn--decline" onClick={() => setConsent('denied')}>
              Decline
            </button>
          </div>
        </div>
      </section>
    );
  }

  // After a choice: a small way back in, only for visitors who were asked.
  if (consentRegion && state !== 'pending') {
    return (
      <div className="ckb-foot">
        <button type="button" className="ckb-settings" onClick={openConsentSettings}>
          Cookie settings
        </button>
      </div>
    );
  }
  return null;
}
