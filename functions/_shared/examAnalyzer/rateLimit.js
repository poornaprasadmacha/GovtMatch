import { checkRateLimit } from '../security.js';

export async function allowExamRequest(env, scope, key, maximum, windowMs) {
  const binding = scope === 'rank' ? env?.EXAM_RANK_LIMITER : env?.EXAM_ANALYSIS_LIMITER;
  if (binding && typeof binding.limit === 'function') {
    try {
      const result = await binding.limit({ key: `${scope}:${key}` });
      if (result?.success === false) return false;
    } catch {
      // Keep the in-process guard as a fallback if the optional Cloudflare binding is unavailable.
    }
  }
  return checkRateLimit(`exam-${scope}:${key}`, maximum, windowMs).allowed;
}
