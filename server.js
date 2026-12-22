import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { Server } from 'socket.io';
import { Game } from './game.js';
import { check, InputError, library } from './packs.js';
import { speech } from './speech.js';

const root = import.meta.dirname;
const token = () => randomBytes(24).toString('hex');
const local = address => {
  const ip = address?.replace(/^::ffff:/, '') ?? '';
  return ip === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip);
};

function lanAddress() {
  const interfaces = Object.entries(networkInterfaces()).sort(([a], [b]) =>
    Number(!a.startsWith('en')) - Number(!b.startsWith('en')));
  return interfaces.flatMap(([, addresses]) => addresses)
    .find(a => a.family === 'IPv4' && !a.internal && local(a.address))?.address;
}

export function createParty({ directory = join(root, 'packs'), address = lanAddress(), port = 3000, defaultPack } = {}) {
  const url = `http://${address ?? 'localhost'}:${port}`;
  const packs = library(directory);
  const available = packs.list();
  check(available.length, `No question packs found in ${directory}.`);
  const initialId = defaultPack ?? (available.some(p => p.id === 'holiday.json') ? 'holiday.json' : available[0].id);
  const game = new Game(packs.get(initialId));
  const secret = token();
  const sessions = new Map();
  const app = express();
  const server = createServer(app);
  const io = new Server(server, {
    allowRequest(req, done) {
      const origin = req.headers.origin;
      done(null, local(req.socket.remoteAddress) && (!origin || origin === `http://${req.headers.host}`));
    }
  });
  app.use((req, res, next) => {
    if (!local(req.socket.remoteAddress)) return res.sendStatus(403);
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });
  app.get(['/', '/tv', '/host'], (req, res) => res.sendFile('public/index.html', { root }));
  app.get('/qr.svg', async (req, res) => {
    res.type('svg').send(await QRCode.toString(url, { type: 'svg', margin: 2 }));
  });
  let clip;
  app.get('/speech/:step', async (req, res) => {
    const { step } = req.params;
    const checkSound = step === 'check' && game.phase === 'lobby';
    if (!checkSound && !(game.spelling && step === String(game.step) && game.remaining)) {
      return res.sendStatus(404);
    }
    if (clip?.step !== step) clip = { step, audio: speech(checkSound ? null : game.round) };
    try {
      const audio = await clip.audio;
      res.set('Cache-Control', 'no-store').type('audio/wav').send(audio);
    } catch (error) {
      if (clip?.step === step) clip = undefined;
      console.error('Could not synthesize TV speech:', error.message);
      res.status(503).send('TV speech unavailable. Check the Samantha voice on the Mac.');
    }
  });
  app.get('/display.woff2', (req, res) => res.sendFile(
    'node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2', { root }));
  app.get('/body.woff2', (req, res) => res.sendFile(
    'node_modules/@fontsource-variable/nunito-sans/files/nunito-sans-latin-wght-normal.woff2', { root }));
  app.use(express.static(join(root, 'public')));

  let timer;
  function update(socket) {
    const { player, role } = socket.data;
    const state = game.view(player);
    state.url = url;
    if (role === 'tv') {
      if (game.phase === 'lobby') state.soundCheck = game.pack.modes.bee.enabled &&
        game.pack.rounds.some(r => r.mode === 'bee' && !r.skip);
      if (game.spelling) state.replays = game.round.replays;
    }
    if (role === 'host') {
      state.host = {
        pack: game.pack, cursor: game.cursor, next: game.nextIndex,
        revision: game.revision, library: packs.list()
      };
    }
    socket.emit('state', state);
  }

  function broadcast() {
    clearTimeout(timer);
    const remaining = game.remaining;
    if (!game.paused && remaining) timer = setTimeout(broadcast, remaining);
    else if (!game.paused && game.spelling) game.advance();
    for (const socket of io.sockets.sockets.values()) update(socket);
  }
  server.on('close', () => clearTimeout(timer));

  io.use((socket, next) => {
    const { role, secret: supplied } = socket.handshake.auth;
    if (!['host', 'tv', 'player'].includes(role)) return next(new Error('Unknown interface.'));
    if (role === 'host' && secret !== supplied) return next(new Error('Open the host link printed in Terminal.'));
    socket.data.role = role;
    next();
  });

  io.on('connection', socket => {
    const data = socket.data;
    function attach(player) {
      data.player = player;
      player.connections++;
    }
    if (data.role === 'player') {
      const player = sessions.get(socket.handshake.auth.token);
      if (player) attach(player);
    }
    socket.on('action', (message, ack) => {
      if (typeof ack !== 'function') return;
      if (game.spelling && !game.paused && !game.remaining) broadcast();
      try {
        check(message && typeof message === 'object', 'Invalid action.');
        const { action, step, pack, revision } = message;
        let result = {};
        if (data.role === 'player') {
          if (action === 'join') {
            check(!data.player, 'Already joined.');
            attach(game.join(message.name));
            result.token = token();
            sessions.set(result.token, data.player);
          } else {
            check(action === 'submit', 'Unknown player action.');
            game.submit(data.player, message);
          }
        } else {
          check(data.role === 'host', 'Host only.');
          if (action === 'edit') game.edit(pack, revision);
          else if (action === 'save') result.id = packs.save(pack);
          else if (action === 'load') {
            check(game.phase === 'lobby', 'Load packs in the lobby.');
            game.edit(packs.get(message.id), revision);
          } else game.control(action, step);
        }
        ack(result);
        broadcast();
      } catch (error) {
        if (!(error instanceof InputError)) console.error(error);
        ack({ error: error instanceof InputError ? error.message : 'Server error. Check Terminal.' });
      }
    });
    socket.on('disconnect', () => {
      if (data.player) {
        data.player.connections--;
        broadcast();
      }
    });
    if (data.player) broadcast();
    else update(socket);
  });
  return { server, io, secret, url };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  const { server, secret, url } = createParty({ port });
  server.listen(port, '0.0.0.0', () => {
    console.log(`\nAliplash\nPlayers: ${url}\nTV:      http://localhost:${port}/tv\nHost:    http://localhost:${port}/host#${secret}\n`);
    if (url.includes('localhost')) console.warn('No LAN address detected. Connect to Wi-Fi and restart.');
  });
}
