const test = require('node:test');
const assert = require('node:assert');
const { createHandler } = require('./handler');

/** Record what the handler sends to Sentry instead of calling it. */
function fakeSentry() {
  const sentry = { captured: [], tags: {}, extras: {}, breadcrumbs: [] };
  sentry.withScope = (callback) =>
    callback({
      setTag: (key, value) => (sentry.tags[key] = value),
      setExtra: (key, value) => (sentry.extras[key] = value),
      addBreadcrumb: (crumb) => sentry.breadcrumbs.push(crumb),
      setFingerprint: (fingerprint) => (sentry.fingerprint = fingerprint),
    });
  sentry.captureException = (err) => sentry.captured.push(err.message);
  return sentry;
}

const entries = {
  'apollo::supergraph::operation_kind': 'query',
  'admin_api::query': '{ a }',
  'admin_api::variables': '{}',
  'admin_api::trace_id': 'Root=1-abc',
};

test('reports an error with the operation tags and returns the payload', () => {
  const sentry = fakeSentry();
  const payload = {
    body: { errors: [{ message: '502 Bad Gateway', path: ['a', 'b'] }] },
    context: { entries },
  };
  const result = createHandler(sentry)(payload);
  assert.strictEqual(result, payload);
  assert.deepStrictEqual(sentry.captured, ['502 Bad Gateway']);
  assert.strictEqual(sentry.tags.kind, 'query');
  assert.strictEqual(sentry.tags.traceId, 'Root=1-abc');
  assert.strictEqual(sentry.extras.query, '{ a }');
  assert.deepStrictEqual(sentry.fingerprint, ['502 Bad Gateway']);
  assert.strictEqual(sentry.breadcrumbs[0].message, 'a > b');
});

test('skips parse and validation errors', () => {
  const sentry = fakeSentry();
  createHandler(sentry)({
    body: {
      errors: [
        { message: 'x', extensions: { code: 'GRAPHQL_PARSE_FAILED' } },
        { message: 'y', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } },
      ],
    },
  });
  assert.deepStrictEqual(sentry.captured, []);
});
