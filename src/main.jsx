import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { initClarity, clarityConsent } from './analytics/clarity.js';
import { initGA } from './analytics/ga.js';
import { initLinkedIn } from './analytics/linkedin.js';
import { persistUtm } from './analytics/utmSource.js';
import { startConsent, getConsentSnapshot } from './consent/consent.js';
import CookieBanner from './consent/CookieBanner.jsx';
import './styles/global.css';
import './styles/button.css';

// Trackers load through the cookie banner: straight away for visitors outside
// the EU/EEA/UK/Switzerland (as before), only after "Accept" inside it.
startConsent({
  load() {
    initClarity(); // Microsoft Clarity — heatmaps + recordings
    if (getConsentSnapshot().consentRegion) clarityConsent(true);
    initGA(); // GA4 — behavioural events
    initLinkedIn(); // LinkedIn Insight Tag
    persistUtm(); // keep this visit's UTM source for the dashboard + Kit
  },
  revoke() {
    clarityConsent(false);
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <CookieBanner />
  </React.StrictMode>
);
