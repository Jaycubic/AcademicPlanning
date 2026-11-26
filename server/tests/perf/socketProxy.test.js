'use strict';
// ACP_ROLE=api forwards /socket.io (long-poll HTTP and the WebSocket upgrade) to the realtime process,
// below Express - exactly where engine.io used to intercept it - so the browser keeps one origin.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const { createSocketProxy } = require('../../realtime/socketProxy');

const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

test('websocket clients reach the realtime server through the API port; other paths stay with Express', async (t) => {
  const realtime = http.createServer();
  const ioServer = new Server(realtime);
  ioServer.on('connection', (s) => s.emit('hello', 'from-realtime'));
  const rtPort = await listen(realtime);

  const proxy = createSocketProxy({ target: `http://127.0.0.1:${rtPort}` });
  const api = http.createServer(proxy.wrap((req, res) => { res.end('express'); }));
  api.on('upgrade', proxy.upgrade);
  const apiPort = await listen(api);
  t.after(() => { ioServer.close(); api.close(); realtime.close(); });

  const client = connect(`http://127.0.0.1:${apiPort}`, { transports: ['websocket'], reconnection: false });
  const msg = await new Promise((resolve, reject) => {
    client.on('hello', resolve);
    client.on('connect_error', reject);
  });
  client.close();
  assert.equal(msg, 'from-realtime');

  const poll = await fetch(`http://127.0.0.1:${apiPort}/socket.io/?EIO=4&transport=polling`);
  assert.equal(poll.status, 200);
  assert.match(await poll.text(), /^0\{"sid"/);                     // engine.io handshake from realtime

  assert.equal(await (await fetch(`http://127.0.0.1:${apiPort}/api/x`)).text(), 'express');
});

test('when realtime is down, socket requests get 502 and the API keeps serving', async (t) => {
  const proxy = createSocketProxy({ target: 'http://127.0.0.1:9', log: () => {} });
  const api = http.createServer(proxy.wrap((req, res) => res.end('express')));
  const apiPort = await listen(api);
  t.after(() => api.close());
  assert.equal((await fetch(`http://127.0.0.1:${apiPort}/socket.io/?EIO=4&transport=polling`)).status, 502);
  assert.equal(await (await fetch(`http://127.0.0.1:${apiPort}/api/ok`)).text(), 'express');
});
