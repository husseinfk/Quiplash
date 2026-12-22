import { randomInt, randomUUID } from 'node:crypto';
import { check, key, text, validatePack } from './packs.js';

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function leaders(rows, field) {
  const best = Math.max(0, ...rows.map(row => row[field]));
  return best ? rows.filter(row => row[field] === best).map(row => row.name) : [];
}

export class Game {
  players = new Map();
  history = [];
  featured = new Set();
  cursor = 0;
  revision = 0;
  step = 0;
  phase = 'lobby';
  paused = false;
  deadline = null;

  constructor(pack) {
    this.pack = validatePack(pack);
  }

  join(input) {
    check(this.phase !== 'final', 'This game has ended.');
    const name = text(input, 20, 'Name');
    check(key(name), 'Choose a visible name.');
    check(!this.roster.some(p => key(p.name) === key(name)), 'That name is taken. Try another.');
    const player = { id: randomUUID(), name, connections: 0, total: 0, ali: 0, bluff: 0, who: 0, bee: 0 };
    this.players.set(player.id, player);
    return player;
  }

  get roster() {
    return [...this.players.values()];
  }

  get nextIndex() {
    return this.pack.rounds.findIndex((r, i) => i >= this.cursor && !r.skip && this.pack.modes[r.mode].enabled);
  }

  edit(input, revision) {
    check(this.phase !== 'final' && this.revision === revision, 'The queue changed. Reload the editor.');
    const pack = validatePack(input);
    check(pack.rounds.length >= this.cursor, 'Missing locked rounds.');
    pack.rounds.splice(0, this.cursor, ...this.pack.rounds.slice(0, this.cursor));
    this.pack = pack;
    this.revision++;
  }

  enter(phase, seconds) {
    this.step++;
    this.phase = phase;
    this.deadline = seconds ? Date.now() + seconds * 1000 : null;
  }

  get remaining() {
    return this.paused ? this.frozen : Math.max(0, this.deadline - Date.now());
  }

  get spelling() {
    return this.phase === 'write' && this.round.mode === 'bee';
  }

  control(action, step) {
    check(step === this.step, 'The game has moved on.');
    check(this.phase !== 'final', 'Game over.');
    if (action === 'replay') {
      check(this.spelling && !this.paused && this.remaining, 'No word to replay.');
      this.round.replays++;
    } else if (action === 'pause') {
      check(!this.paused && this.phase !== 'lobby', 'Cannot pause now.');
      this.frozen = this.remaining;
      this.paused = true;
    } else if (action === 'resume') {
      check(this.paused, 'Game is not paused.');
      if (this.deadline) this.deadline = Date.now() + this.frozen;
      this.paused = false;
    } else if (action === 'extend') {
      check(this.deadline, 'No active timer.');
      if (this.paused) this.frozen += 15000;
      else this.deadline = Date.now() + this.remaining + 15000;
    } else {
      check(!this.paused, 'Resume the game first.');
      check(action === 'next' || (action === 'early' && this.deadline), 'Unknown control.');
      check(action === 'early' || this.progress().ready, 'Still waiting for players.');
      this.advance();
    }
  }

  advance() {
    if (this.phase === 'lobby' || this.phase === 'results') {
      const index = this.nextIndex;
      if (index < 0) {
        check(this.phase !== 'lobby', 'Enable at least one round.');
        return this.enter('final');
      }
      check(this.roster.some(p => p.connections), 'Waiting for players to join.');
      const question = this.pack.rounds[index];
      this.cursor = index + 1;
      this.revision++;
      this.round = {
        ...question, rules: this.pack.modes[question.mode],
        answers: new Map(), votes: new Map(), points: new Map(), story: 0, replays: 0
      };
      if (this.history.at(-1)?.mode !== question.mode) return this.enter('intro');
      return this.enter('write', this.round.rules.write);
    }
    if (this.phase === 'intro') {
      check(this.roster.some(p => p.connections), 'Waiting for players to join.');
      return this.enter('write', this.round.rules.write);
    }

    const r = this.round;
    if (this.phase === 'write') {
      if (this.spelling) {
        for (const [id, guess] of r.answers) {
          if (guess.toLowerCase() === r.word.toLowerCase()) r.points.set(id, r.rules.correct);
        }
        return this.finish();
      }
      this.prepareOptions();
      if (!r.options.length) return this.finish();
    } else if (this.phase === 'vote') {
      this.score();
      if (r.mode !== 'who') return this.finish();
      return this.enter('reveal');
    } else if (this.phase === 'reveal') {
      if (r.story + 1 === r.options.length) return this.finish();
      r.story++;
      r.votes.clear();
    }
    if (r.mode === 'who') this.featured.add(r.options[r.story].authors[0]);
    this.enter('vote', r.rules.vote);
  }

  prepareOptions() {
    const r = this.round;
    const options = [];
    for (const [id, answer] of r.answers) {
      if (!answer) continue;
      const existing = r.mode === 'bluff' && options.find(o => key(o.text) === key(answer));
      if (existing) existing.authors.push(id);
      else options.push({ id: randomUUID(), text: answer, authors: [id] });
    }
    if (r.mode === 'bluff') options.push({ id: randomUUID(), text: r.truth, authors: [] });
    shuffle(options);
    if (r.mode === 'who') {
      // Stable sort keeps the random order within both priority groups.
      const seen = o => Number(this.featured.has(o.authors[0]));
      r.options = options.sort((a, b) => seen(a) - seen(b)).slice(0, 5);
      r.candidates = this.roster.map(({ id, name }) => ({ id, text: name }));
    } else r.options = options;
  }

  choices(id) {
    const r = this.round;
    if (r.mode === 'who') return r.options[r.story].authors.includes(id) ? [] : r.candidates;
    return r.options.filter(o => !o.authors.includes(id));
  }

  required(id) {
    return Math.min(this.round.mode === 'ali' ? 2 : 1, this.choices(id).length);
  }

  progress() {
    if (!this.deadline) return { ready: true };
    const writing = this.phase === 'write';
    const received = writing ? this.round.answers : this.round.votes;
    const pending = this.roster.filter(p => p.connections && !received.has(p.id) && (writing || this.required(p.id)));
    return { done: received.size, total: received.size + pending.length, ready: !pending.length || !this.remaining };
  }

  submit(player, { step, answer, skip, votes }) {
    check(player?.connections && this.players.get(player.id) === player, 'Join first.');
    check(step === this.step && !this.paused && this.remaining, 'This phase is closed or paused.');
    const r = this.round;
    const id = player.id;
    if (this.phase === 'write') {
      check(!r.answers.has(id), 'Already submitted.');
      if (skip === true && r.mode === 'who') return r.answers.set(id, null);
      const value = text(answer, 120, 'Answer');
      check(key(value), 'Please type an answer.');
      if (r.mode === 'bluff') {
        check(![r.truth, ...r.aliases].some(a => key(a) === key(value)),
          'Too close to the truth! Try another bluff.');
      }
      r.answers.set(id, value);
    } else {
      check(this.phase === 'vote' && !r.votes.has(id), 'Already voted or voting closed.');
      const choices = this.choices(id);
      check(Array.isArray(votes) && votes.length && votes.length === this.required(id)
        && new Set(votes).size === votes.length && votes.every(v => choices.some(o => o.id === v)),
      'Choose distinct eligible options.');
      r.votes.set(id, [...votes]);
    }
  }

  score() {
    const r = this.round;
    const add = (id, value) => r.points.set(id, (r.points.get(id) ?? 0) + value);
    if (r.mode === 'who') {
      const story = r.options[r.story];
      story.guesses = [];
      for (const [id, [guess]] of r.votes) {
        if (guess === story.authors[0]) add(id, r.rules.correct);
        story.guesses.push({ voter: this.players.get(id).name, guess: this.players.get(guess).name });
      }
      return;
    }
    for (const option of r.options) {
      option.first = 0;
      option.second = 0;
      option.voters = [];
      for (const [id, ballot] of r.votes) {
        if (ballot[0] === option.id) {
          option.first++;
          option.voters.push(this.players.get(id).name);
          if (!option.authors.length) add(id, r.rules.correct);
        }
        if (ballot[1] === option.id) option.second++;
      }
      for (const id of option.authors) {
        add(id, r.mode === 'ali'
          ? option.first * r.rules.first + option.second * r.rules.second
          : option.first * r.rules.fooled / option.authors.length);
      }
    }
  }

  finish() {
    const r = this.round;
    for (const p of this.roster) {
      const gain = r.points.get(p.id) ?? 0;
      p.total += gain;
      p[r.mode] += gain;
    }
    const board = this.board();
    const answers = (r.options ?? []).map(o => {
      const result = { text: o.text, authors: o.authors.map(id => this.players.get(id).name) };
      if (r.mode === 'ali') return { ...result, first: o.first, second: o.second };
      if (r.mode === 'bluff') return { ...result, voters: o.voters };
      return result;
    });
    const result = { mode: r.mode, prompt: r.prompt, board, answers, winners: leaders(board, 'gain') };
    if (r.mode === 'bee') result.word = r.word;
    this.history.push(result);
    this.enter('results');
  }

  board() {
    return this.roster.map(({ id, name, total, ali, bluff, who, bee }) => ({
      name, total, ali, bluff, who, bee, gain: this.round?.points.get(id) ?? 0
    })).sort((a, b) => b.total - a.total);
  }

  // Explicit public projection. Never serialize a round, ballot map or player record.
  view(player) {
    const r = this.round;
    const state = {
      phase: this.phase, step: this.step, paused: this.paused, remaining: this.remaining,
      progress: this.progress(), online: this.roster.filter(p => p.connections).map(p => p.name),
      number: this.history.length + Number(!['results', 'final', 'lobby'].includes(this.phase))
    };
    if (player) state.me = { name: player.name, total: player.total };
    if (!r) return state;
    state.mode = r.mode;
    if (this.phase === 'intro') {
      state.rules = r.rules;
      return state;
    }
    state.prompt = r.prompt;
    if (this.phase === 'write' && player && r.answers.has(player.id)) {
      state.me.status = r.answers.get(player.id) === null ? 'Skipped' : 'Answer locked in!';
    }
    if (['vote', 'reveal'].includes(this.phase) && r.mode === 'who') {
      const story = r.options[r.story];
      state.story = { text: story.text, index: r.story + 1, count: r.options.length };
      if (this.phase === 'reveal') {
        state.story.author = this.players.get(story.authors[0]).name;
        state.story.guesses = story.guesses;
      }
    }
    if (this.phase === 'vote') {
      const choices = this.choices(player?.id);
      state.options = choices.map(({ id, text }) => ({
        id, text: r.mode === 'bluff' ? text.toLowerCase().replace(/[.!?]+$/, '') : text
      }));
      if (player) {
        state.me.required = this.required(player.id);
        if (r.votes.has(player.id)) state.me.status = 'Vote locked in!';
        else if (!choices.length) state.me.status = r.mode === 'who' ? 'Your story! Sit this one out.' : 'No eligible choices.';
      }
    }
    if (this.phase === 'results' || this.phase === 'final') {
      state.result = this.history.at(-1);
      if (player && r.mode === 'bee') {
        state.me.guess = r.answers.get(player.id);
        state.me.correct = r.points.has(player.id);
      }
      const board = state.result.board;
      state.overall = leaders(board, 'total');
      state.leaders = {};
      for (const { mode } of this.history) state.leaders[mode] = leaders(board, mode);
    }
    return state;
  }
}
