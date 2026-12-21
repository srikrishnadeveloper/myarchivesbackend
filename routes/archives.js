const express = require('express');
const router = express.Router();
const supabase = require('../config/supabase');
const demoArchives = require('../services/demo-archives');
const {
  errorResponse,
  requireMutationAuth,
  mutationRateLimit,
  isUuid
} = require('../utils/security');

const DEMO_MODE = process.env.ARCHIVE_DEMO === 'true';
// Honest read-path degradation: when the upstream store is unreachable at the
// transport level (connection refused/reset/DNS/timeout — not a real PostgREST
// error), list reads fall back to the demo dataset with `demo: true` and
// `degraded: true` flags so API consumers can tell exactly what they got.
// Exact demo IDs exposed by that ledger remain inspectable as labeled fallback
// evidence only while a fresh storage probe still shows transport degradation;
// no other ID is substituted. Writes never fall back. Disable with
// ARCHIVE_DEMO_FALLBACK=false.
const DEMO_FALLBACK = process.env.ARCHIVE_DEMO_FALLBACK !== 'false';
const DEFAULT_LIST_LIMIT = 100;
const MAX_LIST_LIMIT = 500;
const MAX_LIST_OFFSET = 1_000_000;
const MAX_FILTER_LENGTH = 120;
const PRODUCTION_READ_TIMEOUT_MS = 2500;

function validationError(res, message) {
  return errorResponse(res, 400, message);
}

function serverError(res, action, error) {
  console.error(`Server error while trying to ${action}:`, error);
  return errorResponse(res, 500, `Failed to ${action}`);
}

function storageError(res, action, error) {
  console.error(`Archive storage error while trying to ${action}:`, error);
  return errorResponse(res, 502, 'Archive storage is unavailable; retry the request later');
}

function notFound(res) {
  return errorResponse(res, 404, 'Archive entry not found');
}

function isNoRowError(error) {
  return error?.code === 'PGRST116' || /0 rows|no rows/i.test(error?.message || '');
}

function isTransportError(error) {
  const msg = error?.message || '';
  const code = error?.code || '';
  return /ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up|network|timed out|timeout|aborterror|aborted/i.test(msg)
    || /ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/.test(code);
}

function degradedDemoList(res, listQuery) {
  const { data, total } = applyDemoFilters(listQuery);
  return res.json({
    success: true,
    data,
    count: data.length,
    page: pagePayload({ data, total, ...listQuery }),
    demo: true,
    degraded: true,
    timestamp: new Date().toISOString()
  });
}

function degradedDemoEntry(res, archive) {
  return res.json({
    success: true,
    data: archive,
    demo: true,
    degraded: true,
    timestamp: new Date().toISOString()
  });
}

function validateArchiveId(id) {
  if (typeof id !== 'string' || id.length === 0 || id.length > 120) {
    return { error: 'Archive id must be a non-empty identifier' };
  }
  if (!DEMO_MODE && !isUuid(id)) {
    return { error: 'Archive id must be a UUID' };
  }
  return { id };
}

function validateMetadata(metadata) {
  if (metadata === undefined) return { metadata: undefined };
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return { error: 'Metadata must be an object when provided' };
  }

  const normalized = { ...metadata };
  if (normalized.battery_level !== undefined) {
    const battery = normalized.battery_level;
    if (typeof battery !== 'number' || !Number.isFinite(battery) || battery < 0 || battery > 100) {
      return { error: 'battery_level must be a number between 0 and 100' };
    }
  }

  return { metadata: normalized };
}

function normalizeTimestamp(timestamp) {
  if (timestamp === undefined) return { timestamp: undefined };
  if (typeof timestamp !== 'string') {
    return { error: 'timestamp must be an ISO 8601 date-time string' };
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(timestamp);
  if (!match) {
    return { error: 'timestamp must be an ISO 8601 date-time string with seconds and timezone' };
  }

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fractionText = '', zone] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const millisecond = Number(fractionText.padEnd(3, '0') || 0);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return { error: 'timestamp must be a valid ISO 8601 date-time' };
  }

  if (zone !== 'Z') {
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      return { error: 'timestamp timezone offset must be valid' };
    }
  }

  const componentCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second, millisecond));
  const componentsMatch =
    componentCheck.getUTCFullYear() === year &&
    componentCheck.getUTCMonth() === month - 1 &&
    componentCheck.getUTCDate() === day &&
    componentCheck.getUTCHours() === hour &&
    componentCheck.getUTCMinutes() === minute &&
    componentCheck.getUTCSeconds() === second;

  if (!componentsMatch) {
    return { error: 'timestamp must be a valid calendar date-time' };
  }

  const milliseconds = Date.parse(timestamp);
  if (!Number.isFinite(milliseconds)) {
    return { error: 'timestamp must be a valid ISO 8601 date-time' };
  }

  return { timestamp: new Date(milliseconds).toISOString() };
}

function validateArchivePayload(body) {
  const { number, metadata, timestamp } = body || {};
  if (number === undefined || number === null || number === '') {
    return { error: 'Number is required' };
  }
  if (typeof number !== 'number' || !Number.isFinite(number)) {
    return { error: 'Number must be a finite numeric JSON number' };
  }

  const metadataValidation = validateMetadata(metadata);
  if (metadataValidation.error) return metadataValidation;

  const timestampValidation = normalizeTimestamp(timestamp);
  if (timestampValidation.error) return timestampValidation;

  return {
    number,
    metadata: metadataValidation.metadata,
    timestamp: timestampValidation.timestamp
  };
}

function validateUpdatePayload(body) {
  const { number, metadata, timestamp } = body || {};
  const updateData = { updated_at: new Date().toISOString() };
  let hasMutableField = false;

  if (number !== undefined) {
    if (typeof number !== 'number' || !Number.isFinite(number)) {
      return { error: 'Number must be a finite numeric JSON number' };
    }
    updateData.number = number;
    hasMutableField = true;
  }

  if (timestamp !== undefined) {
    const timestampValidation = normalizeTimestamp(timestamp);
    if (timestampValidation.error) return timestampValidation;
    updateData.timestamp = timestampValidation.timestamp;
    hasMutableField = true;
  }

  if (metadata !== undefined) {
    const metadataValidation = validateMetadata(metadata);
    if (metadataValidation.error) return metadataValidation;
    updateData.metadata = metadataValidation.metadata;
    hasMutableField = true;
  }

  if (!hasMutableField) {
    return { error: 'At least one of number, timestamp, or metadata is required' };
  }

  return { updateData };
}

function validateFilterValue(value, name) {
  if (value === undefined) return { value: undefined };
  if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)) {
    return { error: `${name} must be a non-empty string up to ${MAX_FILTER_LENGTH} characters without control characters` };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_FILTER_LENGTH) {
    return { error: `${name} must be a non-empty string up to ${MAX_FILTER_LENGTH} characters without control characters` };
  }
  return { value: trimmed };
}

function validateListQuery(query) {
  let limit = DEFAULT_LIST_LIMIT;
  let offset = 0;

  if (query.limit !== undefined) {
    if (typeof query.limit !== 'string' || !/^\d+$/.test(query.limit)) {
      return { error: 'limit must be a positive integer' };
    }
    limit = Number(query.limit);
    if (limit < 1 || limit > MAX_LIST_LIMIT) {
      return { error: `limit must be between 1 and ${MAX_LIST_LIMIT}` };
    }
  }

  if (query.offset !== undefined) {
    if (typeof query.offset !== 'string' || !/^\d+$/.test(query.offset)) {
      return { error: 'offset must be a non-negative integer' };
    }
    offset = Number(query.offset);
    if (!Number.isSafeInteger(offset) || offset > MAX_LIST_OFFSET) {
      return { error: `offset must be between 0 and ${MAX_LIST_OFFSET}` };
    }
  }

  const sourceValidation = validateFilterValue(query.source, 'source');
  if (sourceValidation.error) return sourceValidation;
  const deviceValidation = validateFilterValue(query.device_id, 'device_id');
  if (deviceValidation.error) return deviceValidation;

  return {
    limit,
    offset,
    source: sourceValidation.value,
    deviceId: deviceValidation.value
  };
}

function pagePayload({ data, total, limit, offset }) {
  const hasTotal = typeof total === 'number';
  const hasMore = hasTotal ? offset + data.length < total : data.length === limit;
  return {
    limit,
    offset,
    returned: data.length,
    total: hasTotal ? total : undefined,
    has_more: hasMore,
    ...(hasMore ? { next_offset: offset + data.length } : {})
  };
}

function applyDemoFilters(options) {
  return demoArchives.query(options);
}

async function queryProductionArchives({ limit, offset, source, deviceId }) {
  let query = supabase
    .from('archives')
    .select('*', { count: 'exact' })
    .order('timestamp', { ascending: false })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (source) query = query.eq('metadata->>source', source);
  if (deviceId) query = query.eq('metadata->>device_id', deviceId);

  return query
    .retry(false)
    .abortSignal(AbortSignal.timeout(PRODUCTION_READ_TIMEOUT_MS));
}

async function probeProductionStorage() {
  try {
    const { error } = await supabase
      .from('archives')
      .select('id')
      .limit(1)
      .retry(false)
      .abortSignal(AbortSignal.timeout(2000));

    if (!error) return { state: 'healthy' };
    return { state: isTransportError(error) ? 'transport-unreachable' : 'storage-error', error };
  } catch (error) {
    return { state: isTransportError(error) ? 'transport-unreachable' : 'storage-error', error };
  }
}

// GET /api/archives - Get archive entries newest measurement first
router.get('/', async (req, res) => {
  const listQuery = validateListQuery(req.query);
  if (listQuery.error) return validationError(res, listQuery.error);
  try {

    if (DEMO_MODE) {
      const { data, total } = applyDemoFilters(listQuery);
      return res.json({
        success: true,
        data,
        count: data.length,
        page: pagePayload({ data, total, ...listQuery }),
        demo: true,
        timestamp: new Date().toISOString()
      });
    }

    const { data, error, count } = await queryProductionArchives(listQuery);
    if (error) {
      if (DEMO_FALLBACK && isTransportError(error)) {
        console.warn('Archive storage unreachable at transport level; serving degraded demo data');
        return degradedDemoList(res, listQuery);
      }
      return storageError(res, 'fetch archives', error);
    }

    const rows = data || [];
    return res.json({
      success: true,
      data: rows,
      count: rows.length,
      page: pagePayload({ data: rows, total: count, ...listQuery }),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    if (DEMO_FALLBACK && isTransportError(error)) {
      console.warn('Archive storage unreachable at transport level; serving degraded demo data');
      return degradedDemoList(res, listQuery);
    }
    return serverError(res, 'fetch archives', error);
  }
});

// GET /api/archives/:id - Get specific archive entry
router.get('/:id', async (req, res) => {
  if (!DEMO_MODE && DEMO_FALLBACK && !isUuid(req.params.id)) {
    const fallbackArchive = demoArchives.get(req.params.id);
    if (fallbackArchive) {
      const storageState = await probeProductionStorage();
      if (storageState.state === 'transport-unreachable') return degradedDemoEntry(res, fallbackArchive);
      if (storageState.state === 'storage-error') return storageError(res, 'verify archive storage degradation', storageState.error);
    }
  }

  const idValidation = validateArchiveId(req.params.id);
  if (idValidation.error) return validationError(res, idValidation.error);
  const id = idValidation.id;
  try {

    if (DEMO_MODE) {
      const data = demoArchives.get(id);
      if (!data) return notFound(res);
      return res.json({ success: true, data, demo: true, timestamp: new Date().toISOString() });
    }

    const { data, error } = await supabase
      .from('archives')
      .select('*')
      .eq('id', id)
      .retry(false)
      .abortSignal(AbortSignal.timeout(PRODUCTION_READ_TIMEOUT_MS))
      .single();

    if (error) {
      if (isNoRowError(error)) return notFound(res);
      // No demo fallback here: substituting a different entry for a requested
      // id would be fabrication — the honest answer is the storage error.
      return storageError(res, 'fetch archive', error);
    }
    if (!data) return notFound(res);

    return res.json({ success: true, data, timestamp: new Date().toISOString() });
  } catch (error) {
    if (isTransportError(error)) return storageError(res, 'fetch archive', error);
    return serverError(res, 'fetch archive', error);
  }
});

// POST /api/archives - Create new archive entry
router.post('/', mutationRateLimit, requireMutationAuth, async (req, res) => {
  try {
    const validation = validateArchivePayload(req.body);
    if (validation.error) return validationError(res, validation.error);

    const archiveData = {
      number: validation.number,
      timestamp: validation.timestamp || new Date().toISOString(),
      metadata: validation.metadata || {},
      created_at: new Date().toISOString()
    };

    if (DEMO_MODE) {
      const data = demoArchives.create(archiveData);
      return res.status(201).json({
        success: true,
        data,
        message: 'Archive entry created successfully',
        demo: true,
        timestamp: new Date().toISOString()
      });
    }

    const { data, error } = await supabase
      .from('archives')
      .insert([archiveData])
      .select()
      .single();

    if (error) return storageError(res, 'create archive entry', error);

    return res.status(201).json({
      success: true,
      data,
      message: 'Archive entry created successfully',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    return serverError(res, 'create archive entry', error);
  }
});

// PUT /api/archives/:id - Update archive entry
router.put('/:id', mutationRateLimit, requireMutationAuth, async (req, res) => {
  try {
    const idValidation = validateArchiveId(req.params.id);
    if (idValidation.error) return validationError(res, idValidation.error);
    const id = idValidation.id;

    const validation = validateUpdatePayload(req.body);
    if (validation.error) return validationError(res, validation.error);
    const updateData = validation.updateData;

    if (DEMO_MODE) {
      const data = demoArchives.update(id, updateData);
      if (!data) return notFound(res);
      return res.json({ success: true, data, message: 'Archive entry updated successfully', demo: true, timestamp: new Date().toISOString() });
    }

    const { data, error } = await supabase
      .from('archives')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      if (isNoRowError(error)) return notFound(res);
      return storageError(res, 'update archive entry', error);
    }
    if (!data) return notFound(res);

    return res.json({ success: true, data, message: 'Archive entry updated successfully', timestamp: new Date().toISOString() });
  } catch (error) {
    return serverError(res, 'update archive entry', error);
  }
});

// DELETE /api/archives/:id - Delete archive entry
router.delete('/:id', mutationRateLimit, requireMutationAuth, async (req, res) => {
  try {
    const idValidation = validateArchiveId(req.params.id);
    if (idValidation.error) return validationError(res, idValidation.error);
    const id = idValidation.id;

    if (DEMO_MODE) {
      const data = demoArchives.remove(id);
      if (!data) return notFound(res);
      return res.json({ success: true, data, message: 'Archive entry deleted successfully', demo: true, timestamp: new Date().toISOString() });
    }

    const { data, error } = await supabase
      .from('archives')
      .delete()
      .eq('id', id)
      .select()
      .single();

    if (error) {
      if (isNoRowError(error)) return notFound(res);
      return storageError(res, 'delete archive entry', error);
    }
    if (!data) return notFound(res);

    return res.json({ success: true, data, message: 'Archive entry deleted successfully', timestamp: new Date().toISOString() });
  } catch (error) {
    return serverError(res, 'delete archive entry', error);
  }
});

module.exports = router;
