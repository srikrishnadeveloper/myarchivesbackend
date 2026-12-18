const DEMO_EPOCH = process.env.ARCHIVE_DEMO_EPOCH || '2026-12-18T12:00:00.000Z';
const epochMs = Date.parse(DEMO_EPOCH);

if (!Number.isFinite(epochMs)) {
  throw new Error('ARCHIVE_DEMO_EPOCH must be a valid ISO timestamp');
}

let nextId = 7;

function isoMinutesBeforeEpoch(minutes) {
  return new Date(epochMs - minutes * 60 * 1000).toISOString();
}

const archives = [
  {
    id: 'demo-archive-003',
    number: 228.4,
    timestamp: isoMinutesBeforeEpoch(9),
    metadata: {
      source: 'voltage_sensor',
      location: 'power_panel',
      unit: 'volts',
      device_id: 'ups_02',
      battery_level: 91,
      calibrated: true,
      updated: true
    },
    created_at: isoMinutesBeforeEpoch(9)
  },
  {
    id: 'demo-archive-002',
    number: 61.8,
    timestamp: isoMinutesBeforeEpoch(18),
    metadata: {
      source: 'humidity_sensor',
      location: 'warehouse',
      unit: 'percent',
      device_id: 'hum_009',
      battery_level: 67,
      calibrated: true,
      updated: false
    },
    created_at: isoMinutesBeforeEpoch(18)
  },
  {
    id: 'demo-archive-001',
    number: 22.6,
    timestamp: isoMinutesBeforeEpoch(31),
    metadata: {
      source: 'temperature_sensor',
      location: 'server_room',
      unit: 'celsius',
      device_id: 'temp_001',
      battery_level: 85,
      calibrated: true,
      updated: true
    },
    created_at: isoMinutesBeforeEpoch(31)
  },
  {
    id: 'demo-archive-004',
    number: 1013.2,
    timestamp: isoMinutesBeforeEpoch(43),
    metadata: {
      source: 'pressure_sensor',
      location: 'roof_mast',
      unit: 'hPa',
      device_id: 'baro_04',
      battery_level: 54,
      calibrated: true,
      updated: true
    },
    created_at: isoMinutesBeforeEpoch(43)
  },
  {
    id: 'demo-archive-005',
    number: 0.42,
    timestamp: isoMinutesBeforeEpoch(57),
    metadata: {
      source: 'vibration_sensor',
      location: 'pump_skid',
      unit: 'g',
      device_id: 'vib_12',
      battery_level: 28,
      calibrated: false,
      updated: true
    },
    created_at: isoMinutesBeforeEpoch(57)
  },
  {
    id: 'demo-archive-006',
    number: 7.4,
    timestamp: isoMinutesBeforeEpoch(71),
    metadata: {
      source: 'flow_sensor',
      location: 'filtration_loop',
      unit: 'l_min',
      device_id: 'flow_03',
      battery_level: 76,
      calibrated: true,
      updated: false
    },
    created_at: isoMinutesBeforeEpoch(71)
  }
];

function measurementTime(archive) {
  const timestampMs = Date.parse(archive.timestamp);
  return Number.isFinite(timestampMs) ? timestampMs : 0;
}

function byMeasurementDescending(a, b) {
  const timestampDelta = measurementTime(b) - measurementTime(a);
  if (timestampDelta !== 0) return timestampDelta;
  return Date.parse(b.created_at) - Date.parse(a.created_at);
}

function matchesFilters(archive, { source, deviceId }) {
  if (source && archive.metadata?.source !== source) return false;
  if (deviceId && archive.metadata?.device_id !== deviceId) return false;
  return true;
}

function query({ limit = 100, offset = 0, source, deviceId } = {}) {
  const filtered = archives
    .filter(archive => matchesFilters(archive, { source, deviceId }))
    .sort(byMeasurementDescending);

  return {
    data: filtered.slice(offset, offset + limit),
    total: filtered.length
  };
}

function get(id) {
  return archives.find(archive => archive.id === id) || null;
}

function create({ number, timestamp, metadata }) {
  const now = new Date().toISOString();
  const archive = {
    id: `demo-archive-${String(nextId++).padStart(3, '0')}`,
    number,
    timestamp: timestamp || now,
    metadata: metadata || {},
    created_at: now
  };
  archives.unshift(archive);
  return archive;
}

function update(id, patch) {
  const archive = get(id);
  if (!archive) return null;
  if (patch.number !== undefined) archive.number = patch.number;
  if (patch.timestamp) archive.timestamp = patch.timestamp;
  if (patch.metadata) archive.metadata = patch.metadata;
  archive.updated_at = new Date().toISOString();
  return archive;
}

function remove(id) {
  const index = archives.findIndex(archive => archive.id === id);
  if (index === -1) return null;
  return archives.splice(index, 1)[0];
}

module.exports = { query, get, create, update, remove, DEMO_EPOCH };
