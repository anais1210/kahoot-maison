import http from 'node:http';
import { WebSocketServer } from 'ws';
import { attachGameServer } from '../server/connection.js';
import { createStore } from '../server/store.js';

const server = http.createServer((_req, res) => {
  res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Ce point d’accès attend une connexion WebSocket.');
});

attachGameServer(new WebSocketServer({ server, maxPayload: 256 * 1024 }), createStore());

export default server;
