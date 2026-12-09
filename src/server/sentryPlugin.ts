// Adapted from @pocket-tools/apollo-utils 3.5.0:
// https://github.com/Pocket/apollo-utils/blob/f90011c733a4cd34506b7752b1e56fc08bb82e16/src/plugins/sentryPlugin.ts

import { ApolloServerPlugin } from '@apollo/server';
import * as Sentry from '@sentry/node';

/**
 * Log and report errors from GraphQL operations to Sentry, tagged with the
 * operation and the ALB trace ID that ties it to load balancer logs.
 */
export const sentryPlugin: ApolloServerPlugin = {
  async requestDidStart() {
    return {
      async didEncounterErrors(ctx) {
        // Requests that fail before an operation is resolved, such as parse
        // errors, are client errors.
        if (!ctx.operation) {
          return;
        }

        const operationKind = ctx.operation.operation;
        const operationQuery = ctx.request.query;
        const operationVariables = JSON.stringify(ctx.request.variables);
        const traceId = ctx.request.http?.headers?.get('x-amzn-trace-id');

        // Unlike the subgraph servers, this gateway does not skip
        // GraphQLErrors: it wraps subgraph failures such as 502 Bad Gateway
        // in them, and skipping would hide real outages.
        for (const err of ctx.errors) {
          console.error(err);

          Sentry.withScope((scope) => {
            scope.setTag('kind', operationKind);
            scope.setExtra('query', operationQuery);
            scope.setExtra('variables', operationVariables);
            if (traceId) {
              scope.setTag('traceId', traceId);
            }
            if (err.path) {
              scope.addBreadcrumb({
                category: 'query-path',
                message: err.path.join(' > '),
                level: 'debug',
              });
            }
            Sentry.captureException(err);
          });
        }
      },
    };
  },
};
