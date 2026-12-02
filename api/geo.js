/**
 * Vercel serverless function — which country is this visitor in?
 *
 * Used only by the cookie banner (src/consent/consent.js): visitors from the
 * EU / EEA / UK / Switzerland are asked before tracking loads; everyone else
 * isn't. Vercel adds the visitor's country (from their IP) to every request
 * as `x-vercel-ip-country`. Nothing is stored or logged; only the 2-letter
 * country code goes back.
 */
import { isConsentCountry } from '../src/consent/consent.js';

export default function handler(req, res) {
  const raw = req.headers['x-vercel-ip-country'];
  const country = String(Array.isArray(raw) ? raw[0] : raw || '').trim().toUpperCase();
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).json({
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    consentRequired: isConsentCountry(country),
  });
}
