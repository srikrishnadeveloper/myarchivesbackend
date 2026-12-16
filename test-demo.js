const { spawn } = require('child_process');

const port = 5399;
const base = `http://127.0.0.1:${port}`;
let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`PASS ${label}`);
  } else {
    failed += 1;
    console.error(`FAIL ${label}`);
  }
}

async function request(path, options = {}) {
  const response = await fetch(`${base}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function waitForServer(child) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited early with ${child.exitCode}`);
    try {
      const { response } = await request('/health');
      if (response.ok) return;
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('server did not become ready');
}

async function main() {
  const child = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, ARCHIVE_DEMO: 'true', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stderr.on('data', chunk => process.stderr.write(chunk));

  try {
    await waitForServer(child);

    const health = await request('/health');
    assert(health.response.ok && health.body.demo === true, 'health reports explicit demo mode');

    const initial = await request('/api/archives');
    assert(initial.response.ok && initial.body.count >= 3, 'seeded archive feed is readable');

    const created = await request('/api/archives', {
      method: 'POST',
      body: JSON.stringify({
        number: 24.8,
        metadata: {
          source: 'temperature_sensor', location: 'server_room', unit: 'celsius',
          device_id: 'temp_test', battery_level: 73, calibrated: true, updated: true
        }
      })
    });
    assert(created.response.status === 201 && created.body.data?.id, 'valid archive creates with 201');
    const id = created.body.data?.id;

    const invalidNumber = await request('/api/archives', {
      method: 'POST', body: JSON.stringify({ number: 'not-a-number' })
    });
    assert(invalidNumber.response.status === 400, 'non-finite number is rejected');

    const invalidBattery = await request('/api/archives', {
      method: 'POST', body: JSON.stringify({ number: 20, metadata: { battery_level: 140 } })
    });
    assert(invalidBattery.response.status === 400, 'battery outside 0-100 is rejected');

    const updated = await request(`/api/archives/${id}`, {
      method: 'PUT', body: JSON.stringify({ number: 25.1 })
    });
    assert(updated.response.ok && updated.body.data?.number === 25.1, 'archive update persists');

    const fetched = await request(`/api/archives/${id}`);
    assert(fetched.response.ok && fetched.body.data?.number === 25.1, 'updated archive is retrievable');

    const deleted = await request(`/api/archives/${id}`, { method: 'DELETE' });
    assert(deleted.response.ok && deleted.body.data?.id === id, 'archive delete succeeds');

    const missing = await request(`/api/archives/${id}`);
    assert(missing.response.status === 404, 'deleted archive returns 404');
  } finally {
    child.kill();
  }

  console.log(`${passed}/${passed + failed} demo API assertions passed`);
  if (failed) process.exit(1);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
