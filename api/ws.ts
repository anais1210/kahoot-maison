import http from 'node:http';
import { WebSocketServer } from 'ws';
import { attachGameServer } from '../server/connection.js';
import { serveImage } from '../server/images.js';
import { createStore } from '../server/store.js';

const store = createStore();
const server = http.createServer((req, res) => void serveImage(store, req, res));

attachGameServer(new WebSocketServer({ server, maxPayload: 512 * 1024 }), store);

export default server;
