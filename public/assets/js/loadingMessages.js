/**
 * GovtMatch — Centralized Loading Copy & Trust Messages
 * Plain Indian English, calm mentor tone, zero emojis, zero unverified stats.
 */

export const SPLASH_TAGLINE = 'Official Govt Jobs. Matched to Your Eligibility.';

export const AUTH_STATUS_RETURNING = 'Syncing your matched Central, State & PSU notifications...';
export const AUTH_STATUS_FIRST_TIME = 'Preparing your eligibility workspace...';
export const AUTH_TRUST_FOOTER = 'Verified official notifications only\u2014mapped directly from recruitment PDFs.';

export const ELIGIBILITY_STEPS = [
  'Scanning active Central, State & PSU notifications...',
  'Checking age limits & category relaxations for your profile...',
  'Matching your degree and specialization against official PDFs...',
  'Filtering out expired and ineligible posts...',
];

export const ELIGIBILITY_TRUST_NOTES = [
  'Official notifications often run 40–80 pages. We read the fine print so you don\u2019t miss a post.',
  'Every job on GovtMatch is mapped directly from official recruitment PDFs.',
  'We check age cut-offs, category rules, and degree eligibility\u2014so you only see jobs you can actually apply for.',
  'No clickbait blogs. No forwarded rumors. Loading verified official notifications...',
];

export const ASPIRANT_TIPS = [
  'Tip: Always check the \u2018Crucial Date\u2019 for age calculation\u2014it is often different from the last date to apply.',
  'Tip: Keep your photo, signature, and category certificate saved under 200KB\u2014most govt portals reject larger files.',
  'Tip: Many Central & PSU exams offer fee waivers for SC/ST/PwBD and female candidates\u2014we highlight them automatically.',
];

export function orgFetchingLabel(orgName) {
  const name = String(orgName || '').trim() || 'organisation';
  return `Fetching latest verified ${name} notifications...`;
}
