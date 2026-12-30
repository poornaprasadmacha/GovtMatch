/**
 * GovtMatch — Private Local Profile Bundle Cache
 * Stores the authenticated candidate's own profile bundle in localStorage
 * for zero-DB client-side eligibility matching. Strictly cleared on sign-out.
 */

const PREFIX = 'gm:profile:v1:';
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function readLocalProfileBundle(userId) {
  if (!userId) return null;
  try {
    const raw = globalThis.localStorage?.getItem(PREFIX + userId);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.bundle || typeof parsed.saved_at !== 'number') return null;
    if (Date.now() - parsed.saved_at > MAX_AGE_MS) return null;
    return parsed.bundle;
  } catch {
    return null;
  }
}

export function writeLocalProfileBundle(userId, bundle) {
  if (!userId || !bundle) return;
  try {
    globalThis.localStorage?.setItem(
      PREFIX + userId,
      JSON.stringify({ saved_at: Date.now(), bundle })
    );
  } catch {}
}

export function patchLocalProfileBundle(userId, updater) {
  if (!userId || typeof updater !== 'function') return null;
  const current = readLocalProfileBundle(userId) || {
    profile: {},
    qualifications: [],
    experience: [],
    certifications: [],
  };
  const next = updater({
    ...current,
    profile: { ...(current.profile || {}) },
    qualifications: Array.isArray(current.qualifications) ? [...current.qualifications] : [],
    experience: Array.isArray(current.experience) ? [...current.experience] : [],
    certifications: Array.isArray(current.certifications) ? [...current.certifications] : [],
  });
  if (next) writeLocalProfileBundle(userId, next);
  return next;
}

export function clearLocalProfileCache() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return;
    for (let i = ls.length - 1; i >= 0; i--) {
      const k = ls.key(i);
      if (k && k.startsWith('gm:profile:')) ls.removeItem(k);
    }
  } catch {}
}
