// Reports GraphQL errors to Sentry, tagged with the operation and the ALB
// trace ID that ties it to load balancer logs. Adapted from the Apollo Server
// sentryPlugin this replaces, which came from @pocket-tools/apollo-utils.

// Requests that fail before an operation is resolved are client errors.
const CLIENT_ERROR_CODES = [
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
];

/**
 * Return the router's response stage handler. Unlike the subgraph servers, this
 * does not skip GraphQL errors: the router wraps subgraph failures such as 502
 * Bad Gateway in them, and skipping would hide real outages.
 */
function createHandler(Sentry) {
  return function handle(payload) {
    const context = payload.context?.entries ?? {};

    for (const err of payload.body?.errors ?? []) {
      if (CLIENT_ERROR_CODES.includes(err.extensions?.code)) {
        continue;
      }
      console.error(JSON.stringify(err));

      Sentry.withScope((scope) => {
        // Groups issues by message, as the Apollo Server plugin did by stack.
        scope.setFingerprint([err.message]);
        scope.setTag('kind', context['apollo::supergraph::operation_kind']);
        scope.setExtra('query', context['admin_api::query']);
        scope.setExtra('variables', context['admin_api::variables']);
        scope.setExtra('extensions', err.extensions);
        if (context['admin_api::trace_id']) {
          scope.setTag('traceId', context['admin_api::trace_id']);
        }
        if (err.path) {
          scope.addBreadcrumb({
            category: 'query-path',
            message: err.path.join(' > '),
            level: 'debug',
          });
        }
        Sentry.captureException(new Error(err.message));
      });
    }

    // Returning the payload unchanged tells the router to continue as-is.
    return payload;
  };
}

module.exports = { createHandler };
