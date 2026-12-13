import http from 'node:http';
import { createApp } from './app.js';

const app = createApp();
const { host, port } = app.config;

const server = http.createServer((req, res) => { app.handle(req, res); });
server.requestTimeout = 60_000;
server.headersTimeout = 15_000;

server.listen(port, host, () => {
  console.log(`EEE Circuit Solver running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
