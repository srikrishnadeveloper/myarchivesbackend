let nextId = 4;

function isoMinutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

const archives = [
  {
    id: 'demo-archive-003',
    number: 228.4,
    timestamp: isoMinutesAgo(9),
    metadata: {
      source: 'voltage_sensor',
      location: 'power_panel',
      unit: 'volts',
      device_id: 'ups_02',
      battery_level: 91,
      calibrated: true,
      updated: true
    },
    created_at: isoMinutesAgo(9)
  },
  {
    id: 'demo-archive-002',
    number: 61.8,
    timestamp: isoMinutesAgo(18),
    metadata: {
      source: 'humidity_sensor',
      location: 'warehouse',
      unit: 'percent',
      device_id: 'hum_009',
      battery_level: 67,
      calibrated: true,
      updated: false
    },
    created_at: isoMinutesAgo(18)
  },
  {
    id: 'demo-archive-001',
    number: 22.6,
    timestamp: isoMinutesAgo(31),
    metadata: {
      source: 'temperature_sensor',
      location: 'server_room',
      unit: 'celsius',
      device_id: 'temp_001',
      battery_level: 85,
      calibrated: true,
      updated: true
    },
    created_at: isoMinutesAgo(31)
  }
];

function list() {
  return [...archives].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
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

module.exports = { list, get, create, update, remove };
