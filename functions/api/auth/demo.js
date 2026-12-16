import { jsonResponse } from '../../_shared/security.js';

/**
 * Demonstration sign-in is disabled in production builds.
 */
export async function onRequestPost() {
  return jsonResponse({
    error: 'DEMO_DISABLED',
    message: 'Demonstration sign-in is disabled in production.',
  }, 403);
}
