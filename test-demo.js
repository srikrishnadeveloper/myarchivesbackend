const { spawn } = require('child_process');
const http = require('http');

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

async function request(base, path, options = {}) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function waitForServer(child, base) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited early with ${child.exitCode}`);
    try {
      const { response, body } = await request(base, '/health');
      // Must verify the marker of OUR server, not just any 200: a fixed test
      // port can collide with an unrelated dev server that answers ok with
      // HTML, and then every downstream assertion fails confusingly.
      if (response.ok && body && body.service === 'archives-backend') return;
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('server did not become ready');
}

async function startServer(port, extraEnv = {}) {
  // Random high port per spawn: fixed ports collide with unrelated dev servers
  // on a shared machine, which previously produced confusing downstream failures.
  port = 20000 + Math.floor(Math.random() * 40000);
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      ARCHIVE_DEMO: 'true',
      PORT: String(port),
      ARCHIVE_RATE_LIMIT_MAX: '1000',
      ...extraEnv
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stderr.on('data', chunk => process.stderr.write(chunk));
  await waitForServer(child, base);
  return { child, base };
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise(resolve => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }, 1200);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function runContractTests() {
  const { child, base } = await startServer(5399, { BUILD_COMMIT: 'test-build-sha' });

  try {
    const health = await request(base, '/health');
    assert(
      health.response.ok && health.body.demo === true && health.response.headers.get('x-request-id'),
      'health reports explicit demo mode and request id'
    );
    assert(
      health.body.build_commit === 'test-build-sha',
      'health exposes configured non-secret build identity for deployment verification'
    );
    assert(health.response.headers.get('x-content-type-options') === 'nosniff', 'security headers are present');

    const traced = await request(base, '/health', { headers: { 'x-request-id': 'contract-trace-1' } });
    assert(
      traced.response.headers.get('x-request-id') === 'contract-trace-1',
      'caller-provided request id is echoed for trace correlation'
    );

    const openapi = await request(base, '/api/openapi.json');
    assert(
      openapi.response.ok && openapi.body.paths?.['/api/archives']?.get && openapi.body.components?.schemas?.Archive,
      'OpenAPI contract is machine-readable'
    );
    assert(
      openapi.body.paths?.['/api/archives']?.post?.security?.some(requirement => Object.keys(requirement).length === 0) &&
      openapi.body.components?.schemas?.ArchiveUpdate?.anyOf?.length === 3,
      'OpenAPI marks mutation auth deployment-dependent and update fields explicit'
    );

    const initial = await request(base, '/api/archives');
    assert(initial.response.ok && initial.body.count === 6, 'seeded archive feed is readable');
    assert(
      initial.body.data?.[0]?.timestamp === '2026-12-18T11:51:00.000Z' &&
      initial.body.data?.[0]?.id === 'demo-archive-003',
      'demo seed timestamps are deterministic'
    );
    assert(
      initial.body.page?.limit === 100 && initial.body.page?.offset === 0 &&
      initial.body.page?.returned === 6 && initial.body.page?.total === 6 &&
      initial.body.page?.has_more === false,
      'default page metadata is explicit and bounded'
    );

    const firstPage = await request(base, '/api/archives?limit=2&offset=0');
    assert(
      firstPage.response.ok && firstPage.body.count === 2 &&
      firstPage.body.page?.total === 6 && firstPage.body.page?.has_more === true &&
      firstPage.body.page?.next_offset === 2,
      'limit and offset paginate with next offset'
    );
    const secondPage = await request(base, '/api/archives?limit=2&offset=2');
    assert(
      secondPage.response.ok && secondPage.body.count === 2 &&
      secondPage.body.data?.[0]?.id !== firstPage.body.data?.[0]?.id,
      'second page continues without repeating the first record'
    );

    for (const [query, label] of [
      ['limit=0', 'zero limit'],
      ['limit=501', 'over-maximum limit'],
      ['limit=abc', 'non-numeric limit'],
      ['offset=-1', 'negative offset'],
      ['offset=1000001', 'over-maximum offset'],
      ['source=', 'empty source filter']
    ]) {
      const invalid = await request(base, `/api/archives?${query}`);
      assert(invalid.response.status === 400 && invalid.body.success === false, `${label} is rejected with a consistent 400`);
    }

    const sourceFiltered = await request(base, '/api/archives?source=temperature_sensor');
    assert(
      sourceFiltered.response.ok && sourceFiltered.body.count === 1 &&
      sourceFiltered.body.data?.[0]?.metadata?.source === 'temperature_sensor' &&
      sourceFiltered.body.page?.total === 1,
      'source filter matches exact telemetry metadata'
    );
    const deviceFiltered = await request(base, '/api/archives?device_id=ups_02');
    assert(
      deviceFiltered.response.ok && deviceFiltered.body.count === 1 &&
      deviceFiltered.body.data?.[0]?.metadata?.device_id === 'ups_02',
      'device_id filter matches exact telemetry metadata'
    );

    const created = await request(base, '/api/archives', {
      method: 'POST',
      body: JSON.stringify({
        number: 24.8,
        timestamp: '2026-12-18T11:30:00Z',
        metadata: {
          source: 'temperature_sensor', location: 'server_room', unit: 'celsius',
          device_id: 'temp_test', battery_level: 73, calibrated: true, updated: true
        }
      })
    });
    assert(
      created.response.status === 201 && created.body.data?.id === 'demo-archive-007' &&
      created.body.data?.timestamp === '2026-12-18T11:30:00.000Z' &&
      created.body.data?.metadata?.battery_level === 73,
      'valid archive creates with normalized timestamp and numeric battery metadata'
    );
    const id = created.body.data?.id;

    const ordered = await request(base, '/api/archives');
    assert(
      ordered.body.data?.[0]?.id === 'demo-archive-003' && ordered.body.data?.[0]?.id !== id,
      'measurement time ordering keeps a backfilled older record out of first position'
    );
    assert(
      ordered.body.data?.findIndex(archive => archive.id === id) > 1,
      'backfilled record remains present in measurement-time order'
    );

    const invalidNumber = await request(base, '/api/archives', {
      method: 'POST', body: JSON.stringify({ number: 'not-a-number' })
    });
    assert(invalidNumber.response.status === 400, 'non-finite number is rejected');

    const numericString = await request(base, '/api/archives', {
      method: 'POST', body: JSON.stringify({ number: '22.6' })
    });
    assert(numericString.response.status === 400, 'numeric strings are rejected instead of silently coerced');

    const invalidTimestamp = await request(base, '/api/archives', {
      method: 'POST', body: JSON.stringify({ number: 20, timestamp: 'yesterday' })
    });
    assert(
      invalidTimestamp.response.status === 400 && /ISO 8601/.test(invalidTimestamp.body.error || ''),
      'invalid measurement timestamp is rejected actionably'
    );

    const impossibleTimestamp = await request(base, '/api/archives', {
      method: 'POST', body: JSON.stringify({ number: 20, timestamp: '2026-02-30T10:00:00Z' })
    });
    assert(
      impossibleTimestamp.response.status === 400 && /calendar date-time/.test(impossibleTimestamp.body.error || ''),
      'impossible calendar dates are rejected instead of JavaScript-normalized'
    );

    const invalidBattery = await request(base, '/api/archives', {
      method: 'POST', body: JSON.stringify({ number: 20, metadata: { battery_level: 140 } })
    });
    assert(invalidBattery.response.status === 400, 'battery outside 0-100 is rejected on create');

    const invalidUpdateBattery = await request(base, `/api/archives/${id}`, {
      method: 'PUT', body: JSON.stringify({ metadata: { battery_level: 101 } })
    });
    assert(invalidUpdateBattery.response.status === 400, 'battery outside 0-100 is rejected on update');

    const emptyUpdate = await request(base, `/api/archives/${id}`, {
      method: 'PUT', body: JSON.stringify({})
    });
    assert(emptyUpdate.response.status === 400, 'empty update patch is rejected');

    const updated = await request(base, `/api/archives/${id}`, {
      method: 'PUT', body: JSON.stringify({ number: 25.1, timestamp: '2026-12-18T11:31:00+00:00' })
    });
    assert(
      updated.response.ok && updated.body.data?.number === 25.1 &&
      updated.body.data?.timestamp === '2026-12-18T11:31:00.000Z',
      'archive update persists and normalizes timestamp offset'
    );

    const fetched = await request(base, `/api/archives/${id}`);
    assert(fetched.response.ok && fetched.body.data?.number === 25.1, 'updated archive is retrievable');

    const missingBeforeDelete = await request(base, '/api/archives/demo-archive-999');
    assert(
      missingBeforeDelete.response.status === 404 && missingBeforeDelete.body.success === false &&
      missingBeforeDelete.body.request_id,
      'missing archive returns consistent 404 with request id'
    );

    const malformed = await request(base, '/api/archives', {
      method: 'POST', body: '{"number":'
    });
    assert(
      malformed.response.status === 400 && malformed.body.error === 'Malformed JSON request body',
      'malformed JSON returns a consistent 400 JSON error'
    );

    const oversized = await request(base, '/api/archives', {
      method: 'POST',
      body: JSON.stringify({ number: 1, metadata: { note: 'x'.repeat(110000) } })
    });
    assert(
      oversized.response.status === 413 && oversized.body.success === false,
      'oversized JSON returns a consistent 413 error'
    );

    const deleted = await request(base, `/api/archives/${id}`, { method: 'DELETE' });
    assert(deleted.response.ok && deleted.body.data?.id === id, 'archive delete succeeds');

    const missing = await request(base, `/api/archives/${id}`);
    assert(missing.response.status === 404, 'deleted archive returns 404');
  } finally {
    await stopServer(child);
  }
}

async function runRateLimitTest() {
  const { child, base } = await startServer(5400, { ARCHIVE_RATE_LIMIT_MAX: '2' });

  try {
    const first = await request(base, '/api/archives', { method: 'POST', body: JSON.stringify({ number: 'bad' }) });
    const second = await request(base, '/api/archives', { method: 'POST', body: JSON.stringify({ number: 'bad' }) });
    const third = await request(base, '/api/archives', { method: 'POST', body: JSON.stringify({ number: 'bad' }) });
    const fourth = await request(base, '/api/archives', { method: 'POST', body: JSON.stringify({ number: 'bad' }) });

    assert(first.response.status === 400 && second.response.status === 400, 'mutations below the limit reach validation');
    assert(
      third.response.status === 429 && third.body.success === false &&
      Number(third.response.headers.get('retry-after')) >= 1,
      'mutation rate limit returns actionable 429'
    );
    assert(fourth.response.status === 429, 'rate-limited client history is not reset by the 429 itself');
  } finally {
    await stopServer(child);
  }
}

function runMutationAuthUnitTests() {
  const { requireMutationAuth } = require('./utils/security');
  const oldDemo = process.env.ARCHIVE_DEMO;
  const oldKey = process.env.ARCHIVE_API_KEY;

  function invoke(apiKey) {
    let nextCalled = false;
    let statusCode = null;
    let payload = null;
    const req = { get: name => name.toLowerCase() === 'x-api-key' ? apiKey : undefined };
    const res = {
      headers: {},
      getHeader(name) { return this.headers[name]; },
      set(name, value) { this.headers[name] = value; },
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; return this; }
    };
    requireMutationAuth(req, res, () => { nextCalled = true; });
    return { nextCalled, statusCode, payload };
  }

  try {
    process.env.ARCHIVE_DEMO = 'false';
    process.env.ARCHIVE_API_KEY = 'test-secret';

    const missing = invoke(undefined);
    assert(
      !missing.nextCalled && missing.statusCode === 401 && missing.payload.success === false,
      'configured production mutation key rejects missing credentials'
    );

    const correct = invoke('test-secret');
    assert(correct.nextCalled && correct.statusCode === null, 'correct production mutation key allows mutation');

    delete process.env.ARCHIVE_API_KEY;
    process.env.ARCHIVE_DEMO = 'false';
    const unconfigured = invoke(undefined);
    assert(
      !unconfigured.nextCalled && unconfigured.statusCode === 503 && unconfigured.payload.success === false,
      'missing production key fails mutations closed instead of exposing them publicly'
    );
    process.env.ARCHIVE_API_KEY = 'test-secret';

    process.env.ARCHIVE_DEMO = 'true';
    const demo = invoke(undefined);
    assert(demo.nextCalled && demo.statusCode === null, 'explicit demo mode intentionally bypasses mutation key');
  } finally {
    if (oldDemo === undefined) delete process.env.ARCHIVE_DEMO; else process.env.ARCHIVE_DEMO = oldDemo;
    if (oldKey === undefined) delete process.env.ARCHIVE_API_KEY; else process.env.ARCHIVE_API_KEY = oldKey;
  }
}

async function runMutationAuthHttpMatrix() {
  const unconfigured = await startServer(0, {
    ARCHIVE_DEMO: 'false',
    ARCHIVE_API_KEY: '',
    SUPABASE_URL: 'https://localhost:1',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key'
  });
  try {
    const write = await request(unconfigured.base, '/api/archives', {
      method: 'POST',
      body: JSON.stringify({ number: 1 })
    });
    assert(
      write.response.status === 503 && write.body.success === false,
      'HTTP production mutation without configured key fails closed with 503'
    );
  } finally {
    await stopServer(unconfigured.child);
  }

  const configured = await startServer(0, {
    ARCHIVE_DEMO: 'false',
    ARCHIVE_API_KEY: 'test-key',
    SUPABASE_URL: 'https://localhost:1',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key'
  });
  try {
    const payload = JSON.stringify({ number: 'bad' });
    const missing = await request(configured.base, '/api/archives', { method: 'POST', body: payload });
    const wrong = await request(configured.base, '/api/archives', {
      method: 'POST',
      headers: { 'x-api-key': 'wrong-key' },
      body: payload
    });
    const correct = await request(configured.base, '/api/archives', {
      method: 'POST',
      headers: { 'x-api-key': 'test-key' },
      body: payload
    });
    assert(missing.response.status === 401, 'HTTP configured production mutation rejects missing key');
    assert(wrong.response.status === 401, 'HTTP configured production mutation rejects wrong key');
    assert(
      correct.response.status === 400,
      'HTTP correct production mutation key passes auth into normal validation'
    );
  } finally {
    await stopServer(configured.child);
  }
}

async function runHealthyStorageFallbackBoundaryTest() {
  const requests = [];
  const mock = http.createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/rest/v1/archives')) {
      res.setHeader('content-range', '0-0/0');
      res.end('[]');
      return;
    }
    res.statusCode = 404;
    res.end('{"message":"mock not found"}');
  });
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  const mockPort = mock.address().port;

  const healthy = await startServer(0, {
    ARCHIVE_DEMO: 'false',
    SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
    SUPABASE_SERVICE_ROLE_KEY: 'test-key'
  });
  try {
    const startupProbeDeadline = Date.now() + 2000;
    while (!requests.some(line => line.startsWith('GET /rest/v1/archives?select=id&limit=1')) && Date.now() < startupProbeDeadline) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const probeCountBefore = requests.filter(line => line.startsWith('GET /rest/v1/archives?select=id&limit=1')).length;
    const entry = await request(healthy.base, '/api/archives/demo-archive-001');
    const probeCountAfter = requests.filter(line => line.startsWith('GET /rest/v1/archives?select=id&limit=1')).length;
    assert(
      entry.response.status === 400 && entry.body.success === false && !entry.body.demo && !entry.body.degraded,
      'healthy production storage never serves synthetic fallback entries as degraded truth'
    );
    assert(
      probeCountAfter === probeCountBefore + 1,
      'fallback detail checks current production storage health before applying degraded labels'
    );
  } finally {
    await stopServer(healthy.child);
    mock.close();
  }
}

async function runBoundedProductionDetailReadTest() {
  // A hung upstream must not make a simple archive-detail read depend on the
  // client library or platform TCP timeout. Reads are safe to abort; writes are
  // deliberately not forced through the same timeout because an aborted write
  // may still have reached storage.
  const sockets = new Set();
  const hangingMock = http.createServer((req, res) => {
    // Intentionally never respond.
  });
  hangingMock.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise(resolve => hangingMock.listen(0, '127.0.0.1', resolve));
  const mockPort = hangingMock.address().port;

  const server = await startServer(0, {
    ARCHIVE_DEMO: 'false',
    SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
    SUPABASE_SERVICE_ROLE_KEY: 'test-key'
  });
  try {
    const started = Date.now();
    const detail = await request(server.base, '/api/archives/00000000-0000-0000-0000-000000000000');
    const elapsedMs = Date.now() - started;
    assert(
      detail.response.status === 502 &&
      detail.body.error === 'Archive storage is unavailable; retry the request later' &&
      !detail.body.demo && !detail.body.degraded,
      'hung production detail read fails as bounded generic storage unavailability'
    );
    assert(
      elapsedMs < 4000,
      `production detail read does not depend on unbounded upstream/TCP timeouts (${elapsedMs}ms)`
    );
  } finally {
    await stopServer(server.child);
    hangingMock.close();
    for (const socket of sockets) socket.destroy();
  }
}

async function runDegradedFallbackTests() {
  // Pin: transport-unreachable upstream degrades reads to honestly-labeled demo
  // data; disabling the fallback or hitting non-transport errors must not.
  const unreachable = await startServer(0, {
    ARCHIVE_DEMO: 'false',
    ARCHIVE_API_KEY: 'test-key',
    SUPABASE_URL: 'https://localhost:1',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key'
  });
  try {
    const listStarted = Date.now();
    const list = await request(unreachable.base, '/api/archives');
    const listElapsedMs = Date.now() - listStarted;
    assert(
      list.response.ok && list.body.demo === true && list.body.degraded === true && Array.isArray(list.body.data),
      'unreachable upstream degrades list reads to honestly-labeled demo data'
    );
    assert(
      listElapsedMs < 4000,
      `fallback list degradation stays interaction-bounded (${listElapsedMs}ms)`
    );
    const fallbackId = (list.body.data[0] || {}).id;
    const entryStarted = Date.now();
    const entry = await request(unreachable.base, '/api/archives/' + fallbackId);
    const entryElapsedMs = Date.now() - entryStarted;
    assert(
      entry.response.ok && entry.body.demo === true && entry.body.degraded === true && entry.body.data?.id === fallbackId,
      'exact fallback entry reads stay inspectable with honest degraded labels'
    );
    assert(
      entryElapsedMs < 4000,
      `fallback detail degradation probe stays interaction-bounded (${entryElapsedMs}ms)`
    );
    const unknownDemoEntry = await request(unreachable.base, '/api/archives/demo-archive-999');
    assert(
      !unknownDemoEntry.response.ok && !unknownDemoEntry.body.demo,
      'entry reads never substitute a different demo entry (anti-fabrication)'
    );
    const write = await request(unreachable.base, '/api/archives', {
      method: 'POST',
      headers: { 'x-api-key': 'test-key' },
      body: JSON.stringify({ number: 1, metadata: { source: 'degraded_write_probe' } })
    });
    assert(
      write.response.status === 502 && !write.body.demo,
      'writes fail closed instead of accepting non-persistent degraded demo data'
    );
  } finally {
    await stopServer(unreachable.child);
  }

  const disabled = await startServer(0, {
    ARCHIVE_DEMO: 'false',
    ARCHIVE_DEMO_FALLBACK: 'false',
    SUPABASE_URL: 'https://localhost:1',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key'
  });
  try {
    const list = await request(disabled.base, '/api/archives');
    assert(
      list.response.status === 502 && !list.body.demo,
      'ARCHIVE_DEMO_FALLBACK=false keeps honest 502 on unreachable upstream'
    );
  } finally {
    await stopServer(disabled.child);
  }
}

async function main() {
  await runContractTests();
  await runRateLimitTest();
  runMutationAuthUnitTests();
  await runMutationAuthHttpMatrix();
  await runHealthyStorageFallbackBoundaryTest();
  await runBoundedProductionDetailReadTest();
  await runDegradedFallbackTests();

  console.log(`${passed}/${passed + failed} demo API assertions passed`);
  if (failed) process.exit(1);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
