const http = require('http');
const Sentry = require('@sentry/node');
const { createHandler } = require('./handler');

Sentry.init({
  dsn: process.env.SENTRY_DSN || '',
  release: process.env.GIT_SHA || '',
  environment: process.env.NODE_ENV || 'development',
});

const handle = createHandler(Sentry);

// Listens on loopback only: the router runs in the same container.
http
  .createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(handle(JSON.parse(Buffer.concat(chunks)))));
    });
  })
  .listen(4028, '127.0.0.1');
