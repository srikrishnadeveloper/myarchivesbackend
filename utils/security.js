const crypto = require('crypto');

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function errorResponse(res, status, error, extra = {}) {
  return res.status(status).json({
    success: false,
    error,
    timestamp: new Date().toISOString(),
    request_id: res.getHeader('x-request-id') || undefined,
    ...extra
  });
}

function safeSecretEqual(provided, expected) {
  const providedBuffer = Buffer.from(String(provided || ''));
  const expectedBuffer = Buffer.from(String(expected || ''));
  return providedBuffer.length === expectedBuffer.length &&
    providedBuffer.length > 0 &&
    crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

function requireMutationAuth(req, res, next) {
  if (process.env.ARCHIVE_DEMO === 'true') return next();

  const configuredKey = process.env.ARCHIVE_API_KEY;
  if (!configuredKey) {
    // Fail closed: an unconfigured production deployment must never silently
    // expose mutations. The previous fail-open behaviour meant a missing env
    // var turned every write endpoint public.
    return errorResponse(res, 503, 'Archive mutations are disabled: ARCHIVE_API_KEY is not configured');
  }

  if (safeSecretEqual(req.get('x-api-key'), configuredKey)) return next();

  res.set('WWW-Authenticate', 'ApiKey realm="archives-mutations"');
  return errorResponse(res, 401, 'A valid x-api-key header is required for archive mutations');
}

function mutationRateLimit(req, res, next) {
  const max = parsePositiveInteger(process.env.ARCHIVE_RATE_LIMIT_MAX, 30);
  const windowMs = parsePositiveInteger(process.env.ARCHIVE_RATE_LIMIT_WINDOW_MS, 60_000);
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();

  for (const [client, hits] of mutationRateLimit.hits) {
    if (hits[0] <= now - windowMs) mutationRateLimit.hits.delete(client);
  }

  const windowStart = now - windowMs;
  const existingHits = mutationRateLimit.hits.get(key) || [];
  if (mutationRateLimit.hits.has(key)) mutationRateLimit.hits.delete(key);
  const hits = existingHits.filter(timestamp => timestamp > windowStart);
  mutationRateLimit.hits.set(key, hits);

  if (hits.length >= max) {
    const retryAfterSeconds = Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000));
    res.set('Retry-After', String(retryAfterSeconds));
    return errorResponse(res, 429, 'Archive mutation rate limit exceeded; retry later', {
      retry_after_seconds: retryAfterSeconds
    });
  }

  hits.push(now);
  while (mutationRateLimit.hits.size > 10_000) {
    mutationRateLimit.hits.delete(mutationRateLimit.hits.keys().next().value);
  }
  return next();
}
mutationRateLimit.hits = new Map();

function isUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

module.exports = {
  errorResponse,
  requireMutationAuth,
  mutationRateLimit,
  isUuid
};
