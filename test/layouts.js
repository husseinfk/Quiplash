import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { createParty } from '../server.js';
import pack from '../packs/holiday.json' with { type: 'json' };

test('phone, desktop host and cast TV play all four modes', { timeout: 45000 }, async t => {
  const party = createParty();
  const browser = await chromium.launch({ channel: 'chrome' });
  const guests = [];
  t.after(async () => {
    guests.forEach(socket => socket.close());
    await browser.close();
    await party.io.close();
  });
  party.server.listen(0, '127.0.0.1');
  await once(party.server, 'listening');
  const url = `http://127.0.0.1:${party.server.address().port}`;
  const errors = [];
  async function open(path, width, height) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + path);
    await page.locator('#network').waitFor({ state: 'hidden' });
    return page;
  }
  async function fits(page, name, vertical = true) {
    await page.evaluate(() => document.fonts.ready);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${name}.png`, fullPage: true });
    const overflow = await page.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      document.documentElement.scrollHeight - innerHeight
    ]);
    assert.ok(!overflow[0] && (!vertical || !overflow[1]), `${name} overflow: ${overflow}`);
  }
  const [phone, tv, host] = await Promise.all([
    open('/', 375, 812), open('/tv', 1280, 720), open(`/host#${party.secret}`, 1366, 850)
  ]);
  host.on('dialog', modal => modal.accept());
  await fits(phone, 'join');
  await fits(host, 'host', false);
  const rounds = ['ali', 'bluff', 'who', 'bee'].map(mode => pack.rounds.find(r => r.mode === mode));
  await host.locator('#import').setInputFiles({
    name: 'short.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...pack, name: 'Short game', rounds }))
  });
  await host.locator('.question').nth(4).waitFor({ state: 'detached' });
  await tv.getByText('Test & enable TV sound').click();
  await tv.getByText('Sound on · Test again').waitFor();
  await phone.locator('input').fill('Ali');
  await phone.getByText('Join game').click();
  await phone.getByText("You're in!").waitFor();
  const names = ['Ada', 'Joy', 'Sam', 'Mona', 'Ava', 'Kai', 'Emily', 'Alex', 'Jo', 'Lee', 'Chris', 'Zara', 'Daniel',
    'Rae', 'Mel', 'Max', 'Ellie', 'Maya', 'Jules', 'Omar', 'Priya', 'Amir', 'Mo', 'Lily'];
  await Promise.all(names.map(async name => {
    const socket = io(url, { auth: { role: 'player' } });
    socket.on('state', state => socket.step = state.step);
    guests.push(socket);
    await socket.emitWithAck('action', { action: 'join', name });
  }));
  await tv.getByText('In the lobby · 25').waitFor();
  await fits(tv, 'lobby');
  async function startMode(name, id) {
    await host.getByText(id === 'ali' ? 'Start game' : 'Next game', { exact: true }).click();
    for (const screen of [tv, phone]) {
      await screen.getByRole('heading', { level: 1, name, exact: true }).waitFor();
      assert.equal(await screen.locator('.rules li').count(), 3);
      assert.equal(await screen.locator('.clock, #answer, #vote').count(), 0);
      await fits(screen, `intro-${id}-${screen === tv ? 'tv' : 'phone'}`);
    }
    await host.getByRole('button', { name: `Start ${name}`, exact: true }).click();
  }
  await startMode('Aliplash', 'ali');
  await phone.locator('textarea').fill('Is there cake?');
  await host.getByText('Pause', { exact: true }).click();
  await phone.getByText('Game paused').waitFor();
  await host.getByText('Resume').click();
  await fits(phone, 'answer');
  await phone.getByText('Submit answer').click();
  await phone.getByText('Answer locked in!').waitFor();
  await phone.reload();
  await phone.getByText('Answer locked in!').waitFor();
  await host.locator('.question').first().click();
  await host.getByLabel('Prompt', { exact: true }).fill('Edited on the fly');
  await host.getByText('Done', { exact: true }).click();
  await host.getByText('Apply changes').click();
  await host.locator('#live').getByText('Edited on the fly').waitFor();
  await Promise.all(guests.map((socket, i) => socket.emitWithAck('action',
    { action: 'submit', step: socket.step, answer: `${names[i]} says hello!` })));
  await host.getByText('Start voting').click();
  await phone.locator('.option').first().click();
  await phone.locator('.option').nth(1).click();
  await fits(phone, 'ballot', false);
  await fits(tv, 'vote');
  await phone.getByText('Lock in vote').click();
  await phone.getByText('Vote locked in!').waitFor();
  await host.getByText('End early').click();
  await tv.getByText('Round 1 winner').waitFor();
  await fits(tv, 'results');
  await fits(phone, 'scores', false);
  await startMode('Bluff', 'bluff');
  await phone.getByText('Edited on the fly').waitFor();
  await phone.locator('textarea').fill('Kentucky Fried Chicken');
  await phone.getByText('Submit answer').click();
  await phone.getByText(/Too close/).waitFor();
  await phone.locator('textarea').fill('Taco Bell');
  await phone.getByText('Submit answer').click();
  await phone.getByText('Answer locked in!').waitFor();
  await phone.getByText(/Too close/).waitFor({ state: 'hidden' });
  await host.getByText('End early').click();
  await phone.getByText('kfc').click();
  await phone.getByText('Lock in vote').click();
  await phone.getByText('Vote locked in!').waitFor();
  await host.getByText('End early').click();
  await tv.getByText(/The truth/).waitFor();
  await fits(tv, 'bluff');
  await startMode('Who Said It?', 'who');
  await phone.getByText('Skip this prompt').click();
  await phone.getByText('Skipped').waitFor();
  const guest = guests[0];
  assert.deepEqual(await guest.emitWithAck('action', { action: 'submit', step: guest.step, answer: 'I hid the remote.' }), {});
  await host.getByText('End early').click();
  await phone.locator('.option').filter({ hasText: 'Ada' }).click();
  await fits(phone, 'guess-phone', false);
  await phone.getByText('Lock in vote').click();
  await phone.getByText('Vote locked in!').waitFor();
  await fits(tv, 'guess');
  await host.getByText('End early').click();
  await tv.getByText(/Ali → Ada/).waitFor();
  await fits(tv, 'reveal');
  await host.getByText('Show results').click();
  await phone.getByText('Ali · 300 pts').waitFor();
  const clips = [];
  tv.on('response', response => {
    if (response.url().includes('/speech/')) clips.push(response.status());
  });
  await startMode('Spelling Bee', 'bee');
  await tv.getByText('Replay word').waitFor();
  await phone.getByText('Use American spelling.').waitFor();
  await fits(tv, 'spelling-tv');
  await fits(phone, 'spelling-phone');
  await phone.locator('#answer input').fill('maneuver');
  await phone.getByText('Lock in spelling').click();
  await phone.getByText('Answer locked in!').waitFor();
  assert.deepEqual(clips, [200]);
  const replay = tv.waitForResponse(response => response.url().includes('/speech/'));
  await host.getByText('Replay on TV').click();
  assert.equal((await replay).status(), 200);
  await host.getByText('End early').click();
  await tv.getByText('Maneuver', { exact: true }).waitFor();
  await tv.getByText('Spelling Bee scores').waitFor();
  await phone.getByText('Ali · 500 pts').waitFor();
  await fits(tv, 'spelling-results');
  await fits(phone, 'spelling-results-phone', false);
  await host.getByText('Show champions').click();
  await tv.getByText('Overall champion').waitFor();
  await fits(tv, 'final');
  await fits(phone, 'final-phone', false);
  assert.deepEqual(errors, []);
});
