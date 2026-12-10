// Runs the production router config and Rhai scripts in Docker against a stub
// subgraph. The JWT and coprocessor plugins need a GraphOS license, so the
// tests drop them and replace JWT token validation with a Rhai script that
// reads claims from a header. That leaves token validation (invalid, expired
// and unknown-key tokens) and the coprocessor wiring untested; see the README.
const test = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const ROUTER_PORT = 14027;
const STUB_PORT = 4999; // Matches the subgraph URL in supergraph.graphql.
const ROUTER = `http://127.0.0.1:${ROUTER_PORT}`;

const CLAIMS = {
  name: 'Ada Lovelace',
  'custom:groups': '["curators","admins"]',
  identities: [{ userId: 'ada@example.com' }],
};
const AUTH_HEADERS = {
  authorization: 'Bearer header.payload.signature',
  'x-test-claims': JSON.stringify(CLAIMS),
  'apollo-require-preflight': 'true',
};

/** Remove a top-level YAML block, comments above it included. */
function dropBlock(yaml, key) {
  return yaml.replace(
    new RegExp(`(^#.*\\n)*^${key}:\\n(^[ #].*\\n|\\n)*`, 'm'),
    '',
  );
}

/** Stub subgraph that records the last request and answers like a subgraph. */
function startStubSubgraph() {
  const stub = { last: null };
  stub.server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      stub.last = { headers: req.headers, body };
      const isUpload = req.headers['content-type']?.startsWith('multipart/');
      let result;
      if (isUpload) {
        result = {
          data: {
            upload: JSON.stringify({
              hasFile: body.includes('file-contents'),
              hasMap: body.includes('"0"'),
            }),
          },
        };
      } else {
        result = { data: { headers: JSON.stringify(req.headers) } };
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(result));
    });
  });
  return new Promise((resolve) =>
    stub.server.listen(STUB_PORT, '127.0.0.1', () => resolve(stub)),
  );
}

const post = (query, headers = AUTH_HEADERS) =>
  fetch(ROUTER, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query }),
  });

let stub, router, tmp;

test.before(async () => {
  stub = await startStubSubgraph();

  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-api-router-'));
  let config = fs.readFileSync(path.join(ROOT, 'router/router.yaml'), 'utf8');
  for (const key of ['authentication', 'coprocessor', 'telemetry']) {
    config = dropBlock(config, key);
  }
  fs.writeFileSync(path.join(tmp, 'router.yaml'), config);
  fs.cpSync(path.join(ROOT, 'router/rhai'), path.join(tmp, 'rhai'), {
    recursive: true,
  });
  fs.copyFileSync(
    path.join(__dirname, 'rhai/main.rhai'),
    path.join(tmp, 'rhai/main.rhai'),
  );

  const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  const image = dockerfile.match(
    /^FROM (ghcr\.io\/apollographql\/router\S+)/m,
  )[1];
  router = spawn(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      'host',
      '--name',
      'admin-api-router-test',
      '-e',
      `PORT=${ROUTER_PORT}`,
      '-v',
      `${tmp}/router.yaml:/config/router.yaml:ro`,
      '-v',
      `${tmp}/rhai:/rhai:ro`,
      '-v',
      `${__dirname}/supergraph.graphql:/supergraph.graphql:ro`,
      image,
      '--config',
      '/config/router.yaml',
      '--supergraph',
      '/supergraph.graphql',
    ],
    { stdio: 'inherit' },
  );

  // The health check returns 503 until the router has loaded a supergraph.
  for (let i = 0; i < 60; i++) {
    const ready = await fetch(
      `${ROUTER}/.well-known/apollo/server-health`,
    ).then(
      (res) => res.status === 200,
      () => false,
    );
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('router did not become healthy');
});

test.after(() => {
  execFileSync('docker', ['rm', '-f', 'admin-api-router-test'], {
    stdio: 'ignore',
  });
  router?.kill();
  stub?.server.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('forwards claims and request headers to the subgraph', async () => {
  const res = await post('{ headers }', {
    ...AUTH_HEADERS,
    'x-forwarded-for': '203.0.113.7, 10.0.0.1',
  });
  assert.strictEqual(res.status, 200);
  const received = JSON.parse((await res.json()).data.headers);
  assert.strictEqual(received.jwt, 'header.payload.signature');
  assert.strictEqual(received.name, 'Ada Lovelace');
  assert.strictEqual(received.groups, 'curators,admins');
  assert.strictEqual(received.username, 'ada@example.com');
  assert.strictEqual(received['origin-client-ip'], '203.0.113.7');
  assert.strictEqual(received['apollo-require-preflight'], 'true');
});

test('returns 500 when the claims have no identity', async () => {
  const claims = JSON.stringify({ ...CLAIMS, identities: [] });
  const res = await post('{ headers }', {
    ...AUTH_HEADERS,
    'x-test-claims': claims,
  });
  assert.strictEqual(res.status, 500);
});

test('answers the health check', async () => {
  const res = await fetch(`${ROUTER}/.well-known/apollo/server-health`);
  assert.strictEqual(res.status, 200);
});

test('allows any origin in a CORS preflight', async () => {
  const res = await fetch(ROUTER, {
    method: 'OPTIONS',
    headers: {
      origin: 'https://curation.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    },
  });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), '*');
  assert.match(
    res.headers.get('access-control-allow-headers'),
    /authorization/,
  );
});

test('blocks GET requests without a preflight header (CSRF)', async () => {
  const res = await fetch(`${ROUTER}/?query=%7Bheaders%7D`);
  assert.strictEqual(res.status, 400);
  assert.strictEqual(
    (await res.json()).errors[0].extensions.code,
    'CSRF_ERROR',
  );
});

/**
 * Return whether the router refused the request. It may reset the connection
 * instead of answering a streamed upload it rejects early.
 */
async function isRejected(init) {
  try {
    return (await fetch(ROUTER, init)).status >= 400;
  } catch {
    return true;
  }
}

function uploadForm(fileSize) {
  const form = new FormData();
  form.append(
    'operations',
    JSON.stringify({
      query: 'mutation ($file: Upload!) { upload(file: $file) }',
      variables: { file: null },
    }),
  );
  form.append('map', JSON.stringify({ 0: ['variables.file'] }));
  const contents = 'file-contents'.padEnd(fileSize, 'x');
  form.append('0', new Blob([contents], { type: 'image/png' }), 'image.png');
  return form;
}

test('forwards a multipart upload and its headers to the subgraph', async () => {
  const res = await fetch(ROUTER, {
    method: 'POST',
    headers: AUTH_HEADERS,
    body: uploadForm(1000),
  });
  const body = await res.json();
  assert.strictEqual(res.status, 200, JSON.stringify(body));
  assert.deepStrictEqual(JSON.parse(body.data.upload), {
    hasFile: true,
    hasMap: true,
  });
  assert.match(stub.last.headers['content-type'], /^multipart\/form-data/);
  assert.strictEqual(stub.last.headers.jwt, 'header.payload.signature');
  assert.strictEqual(stub.last.headers.username, 'ada@example.com');
});

test('forwards a 5 MB upload', async () => {
  const res = await fetch(ROUTER, {
    method: 'POST',
    headers: AUTH_HEADERS,
    body: uploadForm(5_000_000),
  });
  const body = await res.json();
  assert.strictEqual(res.status, 200, JSON.stringify(body));
  assert.strictEqual(JSON.parse(body.data.upload).hasFile, true);
});

test('blocks a multipart upload without a preflight header (CSRF)', async () => {
  const { 'apollo-require-preflight': _, ...headers } = AUTH_HEADERS;
  assert.ok(
    await isRejected({ method: 'POST', headers, body: uploadForm(1000) }),
  );
});

test('rejects a file over the 10 MB limit', async () => {
  const res = await fetch(ROUTER, {
    method: 'POST',
    headers: AUTH_HEADERS,
    body: uploadForm(10_000_001),
  });
  // In stream mode the router answers with a GraphQL error, not a 4xx.
  assert.strictEqual(res.status, 200);
  assert.match((await res.json()).errors[0].message, /Exceeded the limit/);
});

test('returns 401 without claims', async () => {
  const { 'x-test-claims': _, ...headers } = AUTH_HEADERS;
  const res = await post('{ headers }', headers);
  assert.strictEqual(res.status, 401);
  assert.strictEqual(
    (await res.json()).errors[0].extensions.code,
    'AUTH_ERROR',
  );
});
