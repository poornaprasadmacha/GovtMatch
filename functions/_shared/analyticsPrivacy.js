// Keep analytics dimensions limited to public routes and fixed, non-personal values.
export function safeAnalyticsPayload(input = {}) {
  if (!input || typeof input !== 'object') return null;
  let path;
  try {
    const raw = String(input.path || '');
    if (!raw.startsWith('/') || raw.startsWith('//')) return null;
    path = new URL(raw, 'https://govtmatch.ceeras.in').pathname;
  } catch { return null; }
  const publicRoute = /^\/(?:$|(?:jobs|organisations|tools|updates|guides|answer-key-calculator)(?:\/[a-z0-9-]+)*\/?$)/;
  if (!publicRoute.test(path)) return null;
  const entityType = String(input.entity_type || '').toUpperCase();
  const entityId = String(input.entity_id || '');
  const count = Number(input.metadata?.filter_count);
  return {
    event_type: String(input.event_type || '').toUpperCase(),
    path,
    entity_type: entityType === 'JOB' ? 'JOB' : '',
    entity_id: entityType === 'JOB' && /^JOB_[a-z0-9]{6,40}$/i.test(entityId) ? entityId : '',
    metadata: {
      ...(Number.isInteger(count) && count >= 0 && count <= 100 ? { filter_count: count } : {}),
      ...(['mobile', 'desktop', 'tablet'].includes(input.metadata?.device) ? { device: input.metadata.device } : {}),
    },
  };
}
