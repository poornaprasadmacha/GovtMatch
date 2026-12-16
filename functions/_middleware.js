import { jsonResponse } from './_shared/security.js';

/**
 * Cloudflare Pages Functions Global Error Boundary Middleware.
 * Ensures unhandled backend errors always return clean JSON instead of Cloudflare Error 1101 HTML.
 */
export async function onRequest(context) {
  try {
    return await context.next();
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
    return jsonResponse(
      {
        error: err?.code || 'INTERNAL_ERROR',
        message: err?.message || 'An unexpected server error occurred.',
      },
      status
    );
  }
}
