import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { io } from 'socket.io-client';
import { createParty } from '../server.js';

test('25 phones, TV, authorized host, live timer and reconnect', { timeout: 20000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'aliplash-'));
  copyFileSync('packs/holiday.json', join(directory, 'holiday.json'));
  const party = createParty({ directory });
  const sockets = [];
  t.after(async () => {
    sockets.forEach(s => s.close());
    await party.io.close();
    rmSync(directory, { recursive: true });
  });
  party.server.listen(0, '127.0.0.1');
  await once(party.server, 'listening');
  const url = `http://127.0.0.1:${party.server.address().port}`;
  function connect(auth) {
    const socket = io(url, { auth, forceNew: true, reconnection: false });
    sockets.push(socket);
    socket.on('state', s => socket.latest = s);
    return socket;
  }
  async function wait(socket, matches) {
    while (!socket.latest || !matches(socket.latest)) await once(socket, 'state');
    return socket.latest;
  }
  const act = (socket, action, data = {}) => socket.timeout(4000).emitWithAck('action',
    { step: socket.latest?.step, action, ...data });
  const bad = connect({ role: 'host', secret: 'wrong' });
  await once(bad, 'connect_error');
  const host = connect({ role: 'host', secret: party.secret });
  const tv = connect({ role: 'tv' });
  const phones = Array.from({ length: 25 }, () => connect({ role: 'player' }));
  const tokens = await Promise.all(phones.map(async (p, i) => (await act(p, 'join', { name: `Guest${i}` })).token));
  assert.equal(new Set(tokens).size, 25);
  await wait(host, s => s.online.length === 25);
  assert.ok((await act(tv, 'next')).error);
  assert.ok((await act(phones[0], 'next')).error);
  assert.ok((await act(connect({ role: 'player' }), 'join', { name: 'guest1' })).error);
  assert.equal((await fetch(`${url}/packs/holiday.json`)).status, 404);
  assert.equal((await fetch(`${url}/qr.svg`)).headers.get('content-type').split(';')[0], 'image/svg+xml');
  const pack = structuredClone(host.latest.host.pack);
  pack.rounds = pack.rounds.slice(0, 2);
  pack.modes.ali.vote = 1;
  assert.deepEqual(await act(host, 'edit', { pack, revision: 0 }), {});
  const { id } = await act(host, 'save', { pack });
  assert.deepEqual(JSON.parse(readFileSync(join(directory, id))), pack);
  await act(host, 'next');
  await wait(host, s => s.phase === 'intro');
  const intro = await wait(tv, s => s.phase === 'intro');
  assert.equal(intro.rules.vote, 1);
  assert.equal(intro.prompt, undefined);
  await act(host, 'next');
  await Promise.all(phones.map(p => wait(p, s => s.phase === 'write')));
  assert.equal(phones[0].latest.host, undefined);
  assert.equal(tv.latest.host, undefined);
  await Promise.all(phones.map(async (p, i) => {
    assert.deepEqual(await act(p, 'submit', { answer: `Option ${i}` }), {});
  }));
  await wait(host, s => s.progress.done === 25);
  assert.ok(host.latest.progress.ready && host.latest.remaining > 0);
  pack.rounds[1].prompt = 'Live change';
  await act(host, 'edit', { pack, revision: host.latest.host.revision });
  await act(host, 'next');
  const voter = phones[1];
  const ballot = await wait(voter, s => s.phase === 'vote');
  assert.equal(ballot.options.length, 24);
  const votes = [0, 2].map(i => ballot.options.find(o => o.text === `Option ${i}`).id);
  await act(voter, 'submit', { votes });
  phones[0].close();
  await wait(host, s => s.remaining === 0 && s.online.length === 24);
  assert.equal(host.latest.progress.done, 1);
  await act(host, 'next');
  const refreshed = connect({ role: 'player', token: tokens[0] });
  const result = await wait(refreshed, s => s.phase === 'results');
  assert.deepEqual(result.me, { name: 'Guest0', total: 200 });
  assert.equal(result.result.board[0].name, 'Guest0');
  await wait(host, s => s.phase === 'results');
  await act(host, 'next');
  await wait(tv, s => s.phase === 'write' && s.prompt === 'Live change');
});

test('spelling expiry reveals automatically once, then waits for the host', { timeout: 7000 }, async t => {
  const party = createParty();
  party.server.listen(0, '127.0.0.1');
  await once(party.server, 'listening');
  const url = `http://127.0.0.1:${party.server.address().port}`;
  const host = io(url, { auth: { role: 'host', secret: party.secret } });
  const phone = io(url, { auth: { role: 'player' } });
  t.after(async () => {
    host.close();
    phone.close();
    await party.io.close();
  });
  const [{ host: { pack } }] = await once(host, 'state');
  pack.rounds = pack.rounds.slice(-5);
  pack.modes.bee.write = 1;
  await host.emitWithAck('action', { action: 'edit', pack, revision: 0 });
  await phone.emitWithAck('action', { action: 'join', name: 'Ali' });
  assert.equal((await fetch(`${url}/speech/1`)).status, 404);
  const result = new Promise(resolve => phone.on('state', s => {
    if (s.phase === 'results') resolve(s);
  }));
  await host.emitWithAck('action', { action: 'next', step: 0 });
  assert.equal((await fetch(`${url}/speech/1`)).status, 404);
  await host.emitWithAck('action', { action: 'next', step: 1 });
  await phone.emitWithAck('action', { action: 'submit', step: 2, answer: 'maneuver' });
  const state = await result;
  assert.equal(state.me.total, 200);
  assert.equal(state.result.word, 'Maneuver');
  assert.equal((await fetch(`${url}/speech/2`)).status, 404);
  assert.ok((await host.emitWithAck('action', { action: 'next', step: 2 })).error);
  const next = once(phone, 'state');
  await host.emitWithAck('action', { action: 'next', step: state.step });
  const [second] = await next;
  assert.equal(second.number, 2);
  assert.equal(second.me.total, 200);
  assert.doesNotMatch(JSON.stringify(second), /silhouette/i);
});
