import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../game.js';
import sample from '../packs/holiday.json' with { type: 'json' };

function setup(modes, count = 3) {
  const rounds = modes.map(mode => sample.rounds.find(r => r.mode === mode));
  const game = new Game({ ...sample, rounds });
  const players = Array.from({ length: count }, (_, i) => game.join(`P${i}`));
  for (const p of players) p.connections++;
  const next = (action = 'next') => game.control(action, game.step);
  const submit = (p, data) => game.submit(p, { step: game.step, ...data });
  next();
  next();
  return { game, players, next, submit };
}

test('introductions wait for the host, hide the prompt and follow actual mode changes', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const pack = structuredClone(sample);
  pack.rounds = [pack.rounds[0], pack.rounds[1], pack.rounds[5], pack.rounds[2]];
  pack.rounds[0].skip = true;
  pack.modes.ali.write = 23;
  const game = new Game(pack);
  const p = game.join('Guest');
  p.connections++;
  for (const mode of ['ali', 'bluff', 'ali']) {
    game.control('next', game.step);
    const intro = game.view(p);
    assert.equal(intro.phase, 'intro');
    assert.equal(intro.mode, mode);
    assert.deepEqual(intro.rules, pack.modes[mode]);
    assert.equal(intro.prompt, undefined);
    assert.doesNotMatch(JSON.stringify(intro), /kfc|kentucky/i);
    assert.throws(() => game.submit(p, { step: intro.step, answer: 'early' }), /closed/);
    t.mock.timers.tick(120000);
    assert.equal(game.remaining, 0);
    game.control('next', intro.step);
    assert.equal(game.remaining, intro.rules.write * 1000);
    assert.equal(game.view(p).number, intro.number);
    game.control('early', game.step);
    if (game.phase === 'vote') game.control('early', game.step);
  }
  game.control('next', game.step);
  assert.equal(game.phase, 'final');
});

test('Spelling Bee scores only the exact US spelling without a vote or public guesses', () => {
  const { game, players, next, submit } = setup(['bee'], 5);
  const guesses = ['  MaNeuVER ', 'manoeuvre', 'maneuver!', 'maneu ver', 'maneuver'];
  for (const [i, player] of players.entries()) submit(player, { answer: guesses[i] });
  assert.doesNotMatch(JSON.stringify(game.view(players[1])), /maneuver|manoeuvre/i);
  assert.throws(() => submit(players[1], { answer: guesses[0] }), /Already/);
  next('replay');
  assert.equal(game.progress().ready, true);
  next();
  const state = game.view(players[1]);
  assert.equal(state.phase, 'results');
  assert.equal(state.result.word, 'Maneuver');
  assert.equal(state.me.guess, 'manoeuvre');
  assert.equal(state.me.correct, false);
  assert.equal(game.view(players[0]).me.correct, true);
  assert.doesNotMatch(JSON.stringify(game.view()), /manoeuvre/);
  assert.deepEqual(players.map(p => p.total), [200, 0, 0, 0, 200]);
  next();
  assert.deepEqual(game.view().leaders.bee, ['P0', 'P4']);
});

test('older packs load and can add editable spelling rounds with independent scores', () => {
  const old = structuredClone(sample);
  old.rounds = old.rounds.filter(r => r.mode !== 'bee');
  delete old.modes.bee;
  const game = new Game(old);
  const p = game.join('Ali');
  p.connections++;
  const edited = structuredClone(game.pack);
  edited.rounds = sample.rounds.slice(-5);
  edited.modes.bee.correct = 125;
  game.edit(edited, game.revision);
  game.control('next', game.step);
  for (const word of ['Maneuver', 'Silhouette', 'Chrysanthemum', 'Onomatopoeia', 'Synecdoche']) {
    game.control('next', game.step);
    assert.ok(!JSON.stringify(game.view(p)).toLowerCase().includes(word.toLowerCase()));
    game.submit(p, { step: game.step, answer: word });
    game.control('next', game.step);
    assert.equal(game.view(p).result.word, word);
  }
  assert.equal(p.bee, 625);
  assert.equal(p.total, 625);
});

test('ranked ballots, cumulative results, future edits and disabled rounds', () => {
  const { game, players, next, submit } = setup(['ali', 'bluff', 'ali']);
  const [a, b, c] = players;
  const edit = structuredClone(game.pack);
  edit.modes.ali.first = 500;
  edit.modes.bluff.enabled = false;
  edit.rounds[0].prompt = 'Cannot overwrite';
  edit.rounds[2].prompt = 'Edited prompt';
  game.edit(edit, game.revision);
  assert.throws(() => game.edit(edit, 0), /queue changed/);
  assert.notEqual(game.view(a).prompt, edit.rounds[0].prompt);
  assert.throws(() => next(), /waiting/);
  for (const p of players) submit(p, { answer: `${p.name} joke` });
  assert.throws(() => submit(a, { answer: 'again' }), /Already/);
  assert.equal(game.progress().ready, true);
  next();
  const options = game.view().options;
  assert.ok(options.every(o => Object.keys(o).sort().join(',') === 'id,text'));
  const [one, two, three] = players.map(p => options.find(o => o.text.startsWith(p.name)).id);
  for (const votes of [[one, two], [two, two], [two], [two, 'unknown']]) {
    assert.throws(() => submit(a, { votes }), /distinct/);
  }
  submit(a, { votes: [two, three] });
  assert.throws(() => submit(a, { votes: [three, two] }), /Already/);
  submit(b, { votes: [one, three] });
  submit(c, { votes: [one, two] });
  const step = game.step;
  next();
  assert.throws(() => game.control('next', step), /moved on/);
  const first = structuredClone(game.view().result);
  assert.deepEqual(first.board.map(p => p.total), [400, 300, 200]);
  assert.deepEqual(first.winners, ['P0']);
  assert.equal(first.answers.find(o => o.authors[0] === 'P0').first, 2);
  next();
  assert.equal(game.view().prompt, 'Edited prompt');
  submit(c, { answer: 'just one' });
  next('early');
  assert.equal(game.progress().total, 2);
  submit(b, { votes: [game.view(b).options[0].id] });
  next('early');
  assert.deepEqual(game.view().result.board.map(p => p.total), [700, 400, 300]);
  assert.deepEqual(game.history[0], first);
  next();
  assert.deepEqual(game.view().overall, ['P2']);
  assert.deepEqual(game.view().leaders.ali, ['P2']);
});

test('Bluff hides the key, rejects aliases, merges fakes and splits points', () => {
  const { game, players, next, submit } = setup(['bluff'], 4);
  const [a, b, c, d] = players;
  assert.doesNotMatch(JSON.stringify(game.view(a)), /kfc|kentucky/i);
  for (const answer of [' KENTUCKY fried CHICKEN! ', 'K.F.C.']) {
    assert.throws(() => submit(a, { answer }), /truth/);
  }
  ['Taco Bell', 'Taco BELL!', 'Subway', 'Wendy’s'].forEach((answer, i) => submit(players[i], { answer }));
  next();
  const options = game.view().options;
  assert.equal(options.length, 4);
  assert.ok(options.every(o => Object.keys(o).sort().join(',') === 'id,text'));
  const fake = options.find(o => o.text === 'taco bell').id;
  const truth = options.find(o => o.text === 'kfc').id;
  for (const p of [a, b]) {
    assert.throws(() => submit(p, { votes: [fake] }), /distinct/);
    submit(p, { votes: [truth] });
  }
  submit(c, { votes: [fake] });
  submit(d, { votes: [options.find(o => o.text === 'subway').id] });
  next();
  const result = game.view().result;
  assert.deepEqual(result.board.map(p => p.total), [250, 250, 100, 0]);
  assert.deepEqual(result.winners, ['P0', 'P1']);
  assert.deepEqual(result.answers.find(o => !o.authors.length).voters, ['P0', 'P1']);
  assert.deepEqual(result.answers.find(o => o.authors.length === 2).voters, ['P2']);
});

test('stories are private, volunteer-only, capped, and favor previously unseen authors', () => {
  const { game, players, next, submit } = setup(['who', 'who'], 8);
  const featured = new Set();
  for (let round = 1; round <= 2; round++) {
    for (const p of players.slice(0, 7)) submit(p, { answer: `story ${p.name}` });
    submit(players[7], { skip: true });
    assert.doesNotMatch(JSON.stringify(game.view()), /story P/);
    next();
    for (let i = 0; i < 5; i++) {
      const view = game.view(players[7]);
      assert.equal(view.story.author, undefined);
      assert.equal(view.story.count, 5);
      const author = players.find(p => view.story.text === `story ${p.name}`);
      if (i < 2) assert.ok(!featured.has(author));
      featured.add(author);
      assert.equal(game.view(author).options.length, 0);
      assert.throws(() => submit(author, { votes: [author.id] }), /distinct/);
      submit(players[7], { votes: [author.id] });
      next('early');
      assert.equal(game.view().story.author, author.name);
      assert.deepEqual(game.view().story.guesses, [{ voter: 'P7', guess: author.name }]);
      assert.equal(players[7].total, (round - 1) * 500);
      next();
    }
    assert.equal(game.view().result.board[0].total, round * 500);
    next();
  }
  assert.equal(featured.size, 7);
  assert.deepEqual(game.view().leaders.who, ['P7']);
});

test('pause, extend, expiry, partial participation and no submissions', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const { game, players: [a, b, c], next, submit } = setup(['ali', 'who']);
  submit(a, { answer: 'single' });
  next('pause');
  t.mock.timers.tick(70000);
  assert.throws(() => submit(b, { answer: 'paused' }), /paused/);
  next('extend');
  next('resume');
  assert.equal(game.remaining, 75000);
  t.mock.timers.tick(75000);
  assert.throws(() => submit(b, { answer: 'late' }), /closed/);
  next();
  c.connections--;
  submit(b, { votes: [game.view(b).options[0].id] });
  assert.equal(game.progress().ready, true);
  next();
  assert.equal(a.total, 200);
  next();
  assert.equal(game.phase, 'intro');
  next();
  next('early');
  assert.equal(game.phase, 'results');
  assert.deepEqual(game.view().result.answers, []);
});
